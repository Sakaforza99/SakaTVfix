package com.lagradost.cloudstream3

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.appcompat.app.AlertDialog
import com.lagradost.cloudstream3.utils.ExtractorLinkType
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.selects.select
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.security.SecureRandom
import java.util.UUID

/** Experimental, local-only bridge for user-installed, trusted providers.
 * No plugin installation, media relay, or authentication override. */
object SakaLocalBridge {
    private val installedPlugins = linkedMapOf<String, com.lagradost.cloudstream3.plugins.BasePlugin>()
    private var enabledPlugins = linkedSetOf<String>()
    private var lastConfigAt = 0L
    private var currentPlugin = ""
    private const val PANEL = "https://sakatv.serv00.net/eklenti_panel.php?api=1"
    private var embeddedInitialized = false

    private fun readLimited(input: java.io.InputStream, limit: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(8192)
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            require(out.size() + n <= limit) { "Response too large" }
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }
    private fun embeddedCatalog(context: Context): JSONObject = context.assets.open("saka-embedded/plugins/index.json").use {
        JSONObject(String(readLimited(it, 262144), Charsets.UTF_8))
    }
    private fun refreshSelection(context: Context, force: Boolean) {
        if (!force && lastConfigAt != 0L && android.os.SystemClock.elapsedRealtime() - lastConfigAt < 60000L) return
        val connection = java.net.URL(PANEL).openConnection() as javax.net.ssl.HttpsURLConnection
        connection.connectTimeout = 5000
        connection.readTimeout = 7000
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        connection.setRequestProperty("Accept", "application/json")
        try {
            require(connection.responseCode == 200) { "Panel HTTP ${connection.responseCode}" }
            val config = connection.inputStream.use { JSONObject(String(readLimited(it, 262144), Charsets.UTF_8)) }
            require(config.optInt("schema") == 1)
            val ids = config.getJSONArray("enabledIds")
            require(ids.length() <= 300)
            val newIds = linkedSetOf<String>()
            for (i in 0 until ids.length()) {
                val id = ids.getString(i)
                require(id.matches(Regex("[A-Za-z0-9_.-]{1,100}")))
                newIds.add(id)
            }
            enabledPlugins = newIds
            lastConfigAt = android.os.SystemClock.elapsedRealtime()
            if (currentPlugin !in enabledPlugins) { currentPlugin = ""; entries.clear() }
            // A disabled provider is no longer available to the bridge. Its instance stays cached
            // until process exit to avoid unsafe class-loader reinitialization on older devices.
        } finally { connection.disconnect() }
    }
    private fun selectPlugin(context: Context, bundledRecTV: String, id: String, retainEntries: Boolean = false): JSONObject {
        require(id in enabledPlugins) { "Eklenti panelde pasif" }
        val descriptor = embeddedCatalog(context).optJSONObject(id) ?: error("Eklenti bu APK'da yok")
        if (currentPlugin != id && !retainEntries) entries.clear()
        val existing = installedPlugins[id]
        val instance = existing ?: run {
            val file = if (id == "RecTVBC") java.io.File(bundledRecTV) else {
                val dir = java.io.File(context.codeCacheDir, "saka_cs3_embedded")
                require(dir.isDirectory || dir.mkdirs())
                val tmp = java.io.File.createTempFile("plugin-", ".cs3", dir)
                try {
                    context.assets.open("saka-embedded/plugins/$id.cs3").use { input ->
                        java.io.FileOutputStream(tmp).use { output ->
                            require(tmp.setReadOnly())
                            output.write(readLimited(input, 4194304)); output.fd.sync()
                        }
                    }
                } catch (e: Throwable) { tmp.delete(); throw e }
                tmp
            }
            val manifest = java.util.zip.ZipFile(file).use { archive ->
                val entry = archive.getEntry("manifest.json") ?: error("Manifest missing")
                archive.getInputStream(entry).use { JSONObject(String(readLimited(it, 65536), Charsets.UTF_8)) }
            }
            val className = manifest.getString("pluginClassName")
            val loader = dalvik.system.PathClassLoader(file.absolutePath, SakaLocalBridge::class.java.classLoader)
            val plugin = loader.loadClass(className).getDeclaredConstructor().newInstance() as com.lagradost.cloudstream3.plugins.BasePlugin
            plugin.filename = file.absolutePath
            if (manifest.optBoolean("requiresResources")) {
                val resourcePlugin = plugin as? com.lagradost.cloudstream3.plugins.Plugin
                    ?: error("Android kaynakları için Plugin gerekli")
                val assets = android.content.res.AssetManager::class.java.getDeclaredConstructor().newInstance()
                val addAssetPath = android.content.res.AssetManager::class.java.getMethod("addAssetPath", String::class.java)
                val cookie = addAssetPath.invoke(assets, file.absolutePath) as? Int ?: 0
                require(cookie != 0) { "Eklenti kaynak dosyası yüklenemedi" }
                @Suppress("DEPRECATION")
                val pluginResources = android.content.res.Resources(
                    assets, context.resources.displayMetrics, context.resources.configuration
                )
                resourcePlugin.resources = pluginResources
            }
            if (plugin is com.lagradost.cloudstream3.plugins.Plugin) plugin.load(context.applicationContext) else plugin.load()
            val apis = APIHolder.allProviders
            apis.withLock { apis.filter { it.sourcePlugin == file.absolutePath }.forEach { it.init() } }
            installedPlugins[id] = plugin
            plugin
        }
        currentPlugin = id
        val list = APIHolder.allProviders
        val names = list.withLock { list.filter { it.sourcePlugin == instance.filename }.map { it.name }.distinct().sorted() }
        return JSONObject().put("providers", JSONArray(names)).put("plugin", id).put("name", descriptor.optString("name", id))
    }
    /** Panel is a selection API, never a source of executable code. */
    @JvmStatic @Synchronized
    fun embedded(context: Context, pluginPath: String, path: String, arguments: String): String {
        return try {
            if (!embeddedInitialized) {
                CloudStreamApp.initEmbeddedContext(context.applicationContext)
                embeddedInitialized = true
            }
            val args = JSONObject(arguments)
            require(path in setOf("/status", "/sections", "/catalog", "/search", "/detail", "/play"))
            val selection = args.optString("plugin")
            val listing = path == "/status" && selection.isEmpty()
            refreshSelection(context, listing)
            if (listing) {
                val catalog = embeddedCatalog(context)
                val array = JSONArray()
                val missing = JSONArray()
                for (id in enabledPlugins) {
                    val p = catalog.optJSONObject(id)
                    if (p != null) array.put(JSONObject().put("id", id).put("name", p.optString("name", id))) else missing.put(id)
                }
                JSONObject().put("plugins", array).put("unavailable", missing).toString()
            } else if (path == "/status") {
                selectPlugin(context, pluginPath, selection).toString()
            } else {
                require(currentPlugin.isNotEmpty() && currentPlugin in enabledPlugins) { "Eklenti panelde pasif" }
                val q = args.keys().asSequence().associateWith { args.optString(it) }.toMutableMap()
                val previousPlugin = currentPlugin
                val alternate = "HdFilmCehennemi2"
                // A merged search may select only the configured alternate, and only
                // while both catalogs are enabled. Never accept an arbitrary plugin ID.
                val requested = q["catalogPlugin"].orEmpty()
                val entryOwner = if (path == "/detail" || path == "/play") entries[q["id"]]?.owner else null
                val scoped = when {
                    requested.isNotEmpty() -> {
                        require(path == "/search" && previousPlugin == "RecTVBC" && requested == alternate)
                        alternate
                    }
                    entryOwner != null && entryOwner != previousPlugin -> {
                        require(previousPlugin == "RecTVBC" && entryOwner == alternate) { "Expired item" }
                        alternate
                    }
                    else -> previousPlugin
                }
                try {
                    if (scoped != previousPlugin) {
                        require(scoped in enabledPlugins) { "Eklenti panelde pasif" }
                        val selected = selectPlugin(context, pluginPath, scoped, retainEntries = true)
                        if (path == "/search") {
                            val names = selected.getJSONArray("providers")
                            require(names.length() > 0) { "Alternatif katalog sağlayıcısı bulunamadı" }
                            q["provider"] = names.getString(0)
                        }
                    }
                    runBlocking { withTimeout(90000L) { dispatch(path, q) } }.toString()
                } finally {
                    currentPlugin = previousPlugin
                }
            }
        } catch (e: Throwable) {
            android.util.Log.e("SakaEmbedded", "Engine: " + e.javaClass.name)
            JSONObject().put("error", "Motor: " + e.javaClass.simpleName + " · " + (e.message ?: "").take(140)).toString()
        }
    }

    private val mediaHeaderNames = setOf("user-agent", "referer", "origin")
    private fun validMediaOrigin(value: String): Boolean {
        if (value.isEmpty()) return true
        if (value.length > 512 || value.any { it.code !in 33..126 }) return false
        return try {
            val uri = java.net.URI(value)
            uri.scheme == "https" && !uri.host.isNullOrEmpty() && uri.rawUserInfo == null &&
                uri.rawPath.isNullOrEmpty() && uri.rawQuery == null && uri.rawFragment == null &&
                (uri.port == -1 || uri.port in 1..65535)
        } catch (_: Exception) { false }
    }

    private const val PORT = 18765
    private var server: ServerSocket? = null
    private var token = ""
    private data class Entry(val provider: String, val value: String, val episode: Boolean = false, val owner: String)
    private val entries = LinkedHashMap<String, Entry>()

    fun offer(activity: Activity) {
        AlertDialog.Builder(activity).setTitle("SakaTV CS3 köprüsü (deneysel)")
            .setMessage("Yalnızca cihaz içinden bağlantı açılır. Güvendiğiniz ve kullanma yetkiniz olan eklentileri normal CloudStream arayüzünden kurun. Köprü bu işlemde otomatik eklenti kurmaz.")
            .setNegativeButton("Kapalı kalsın") { _, _ -> stop() }
            .setPositiveButton("Köprüyü aç") { _, _ ->
                try {
                    val code = start()
                    AlertDialog.Builder(activity).setTitle("SakaTV eşleştirme kodu")
                        .setMessage(code).setPositiveButton("Kopyala") { _, _ ->
                            val clipboard = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            clipboard.setPrimaryClip(ClipData.newPlainText("SakaTV", code))
                        }.setNegativeButton("Tamam", null).show()
                } catch (e: Exception) {
                    AlertDialog.Builder(activity).setMessage("Köprü açılamadı: ${e.javaClass.simpleName}")
                        .setPositiveButton("Tamam", null).show()
                }
            }.show()
    }

    @Synchronized private fun start(): String {
        if (server != null) return token
        val code = ByteArray(12).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it.toInt() and 255) }
        val listener = ServerSocket(PORT, 4, InetAddress.getByName("127.0.0.1"))
        token = code
        server = listener
        Thread({
            while (!listener.isClosed) {
                try { listener.accept().use { serve(it, code) } }
                catch (_: Exception) { if (listener.isClosed) break }
            }
        }, "SakaTV-local-bridge").apply { isDaemon = true; start() }
        return code
    }
    @Synchronized private fun stop() {
        server?.close(); server = null; token = ""
    }
    private fun line(input: InputStream): String {
        val data = java.io.ByteArrayOutputStream()
        while (data.size() < 8192) {
            val b = input.read(); if (b < 0 || b == 10) return data.toString("UTF-8").trimEnd('\r')
            data.write(b)
        }
        error("Request line too long")
    }
    private fun reply(socket: Socket, status: String, body: JSONObject) {
        val bytes = body.toString().toByteArray(Charsets.UTF_8)
        val h = "HTTP/1.1 $status\r\nContent-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, OPTIONS\r\nAccess-Control-Allow-Headers: X-Saka-Key\r\nAccess-Control-Allow-Private-Network: true\r\nConnection: close\r\nContent-Length: ${bytes.size}\r\n\r\n"
        socket.getOutputStream().apply { write(h.toByteArray(Charsets.US_ASCII)); write(bytes); flush() }
    }
    private fun serve(socket: Socket, code: String) {
        socket.soTimeout = 3000
        try {
            val input = socket.getInputStream().buffered()
            val parts = line(input).split(' ')
            if (parts.size != 3) return
            val headers = mutableMapOf<String, String>()
            var ended = false
            for (i in 0 until 32) {
                val h = line(input)
                if (h.isEmpty()) { ended = true; break }
                if (':' in h) headers[h.substringBefore(':').lowercase()] = h.substringAfter(':').trim()
            }
            if (!ended) return
            if (parts[0] == "OPTIONS") { reply(socket, "200 OK", JSONObject()); return }
            if (parts[0] != "GET" || headers["x-saka-key"] != code) {
                reply(socket, "403 Forbidden", JSONObject().put("error", "Eşleştirme gerekli")); return
            }
            val uri = parts[1]
            val query = uri.substringAfter('?', "").split('&').filter { '=' in it }.associate {
                URLDecoder.decode(it.substringBefore('='), "UTF-8") to URLDecoder.decode(it.substringAfter('='), "UTF-8")
            }
            val result = runBlocking { withTimeout(90000L) { dispatch(uri.substringBefore('?'), query) } }
            reply(socket, "200 OK", result)
        } catch (e: Exception) {
            runCatching { reply(socket, "500 Internal Server Error", JSONObject().put("error", e.javaClass.simpleName)) }
        }
    }
    private fun remember(provider: String, value: String, episode: Boolean = false): String {
        while (entries.size >= 2500) entries.remove(entries.keys.first())
        val id = UUID.randomUUID().toString()
        entries[id] = Entry(provider, value, episode, currentPlugin)
        return id
    }
    private fun provider(name: String): MainAPI {
        val plugin = installedPlugins[currentPlugin] ?: error("Provider not loaded")
        val list = APIHolder.allProviders
        return list.withLock { list.firstOrNull { it.name == name && it.sourcePlugin == plugin.filename } } ?: error("Provider not loaded")
    }
    private fun item(api: MainAPI, result: SearchResponse): JSONObject = JSONObject()
        .put("id", remember(api.name, result.url)).put("title", result.name)
        .put("kind", result.type?.name ?: "Others").put("poster", result.posterUrl ?: "")
    private fun page(items: List<SearchResponse>, api: MainAPI, more: Boolean): JSONObject = JSONObject()
        .put("items", JSONArray(items.take(1000).map { item(api, it) })).put("more", more)
    private suspend fun dispatch(path: String, q: Map<String,String>): JSONObject {
        when (path) {
            "/status" -> {
                val list = APIHolder.apis
                return JSONObject().put("schema", 1).put("providers", JSONArray(list.withLock { list.map { it.name }.distinct().sorted() }))
            }
            "/sections" -> {
                val api = provider(q["provider"] ?: "")
                return JSONObject().put("sections", JSONArray(api.mainPage.mapIndexed { i, p -> JSONObject().put("index", i).put("name", p.name) }))
            }
            "/catalog" -> {
                val api = provider(q["provider"] ?: "")
                val s = api.mainPage.getOrNull(q["section"]?.toIntOrNull() ?: 0) ?: error("Section not found")
                val result = api.getMainPage((q["page"]?.toIntOrNull() ?: 1).coerceIn(1,1000), MainPageRequest(s.name, s.data, s.horizontalImages))
                return page(result?.items?.flatMap { it.list }.orEmpty(), api, result?.hasNext == true)
            }
            "/search" -> {
                val api = provider(q["provider"] ?: "")
                val result = api.search(q["q"].orEmpty().take(150), (q["page"]?.toIntOrNull() ?: 1).coerceIn(1,1000))
                return page(result?.items.orEmpty(), api, result?.hasNext == true)
            }
            "/detail" -> {
                val entry = entries[q["id"]] ?: error("Expired item")
                require(entry.owner == currentPlugin) { "Expired item" }
                val api = provider(entry.provider)
                val loaded = api.load(entry.value) ?: error("No detail")
                val episodes = when (loaded) {
                    is MovieLoadResponse -> listOf(JSONObject().put("id", remember(api.name, loaded.dataUrl, true)).put("title", loaded.name))
                    is LiveStreamLoadResponse -> listOf(JSONObject().put("id", remember(api.name, loaded.dataUrl, true)).put("title", loaded.name))
                    is TvSeriesLoadResponse -> loaded.episodes.take(500).map { e -> JSONObject().put("id", remember(api.name, e.data, true)).put("title", "S${e.season ?: 1} B${e.episode ?: "?"} ${e.name.orEmpty()}") }
                    is AnimeLoadResponse -> loaded.episodes.values.flatten().distinctBy { it.data }.take(500).map { e -> JSONObject().put("id", remember(api.name, e.data, true)).put("title", "S${e.season ?: 1} B${e.episode ?: "?"} ${e.name.orEmpty()}") }
                    else -> return JSONObject().put("error", "Desteklenmeyen içerik: ${loaded.javaClass.simpleName}")
                }
                return JSONObject().put("title", loaded.name).put("kind", loaded.type.name).put("episodes", JSONArray(episodes))
            }
            "/play" -> {
                val entry = entries[q["id"]] ?: error("Expired item")
                require(entry.owner == currentPlugin) { "Expired item" }
                require(entry.episode)
                val api = provider(entry.provider)
                val results = java.util.Collections.synchronizedList(mutableListOf<JSONObject>())
                val seen = java.util.concurrent.atomic.AtomicInteger()
                // Diagnostic counters only; never disclose URLs, tokens, headers or credentials.
                val reasons = java.util.concurrent.ConcurrentHashMap<String, java.util.concurrent.atomic.AtomicInteger>()
                val formats = java.util.concurrent.ConcurrentHashMap<String, java.util.concurrent.atomic.AtomicInteger>()
                val extraHeaderTypes = java.util.concurrent.ConcurrentHashMap<String, java.util.concurrent.atomic.AtomicInteger>()
                fun count(map: java.util.concurrent.ConcurrentHashMap<String, java.util.concurrent.atomic.AtomicInteger>, key: String) {
                    val counter = map[key] ?: java.util.concurrent.atomic.AtomicInteger().let { map.putIfAbsent(key, it) ?: it }
                    counter.incrementAndGet()
                }
                val fastFirst = q["fastFirst"] == "1"
                val firstAccepted = CompletableDeferred<Unit>()
                suspend fun collectLinks() {
                    api.loadLinks(entry.value, false, {}, { link ->
                        seen.incrementAndGet()
                        // Direct public/authorized media only. No credentials, verifier, DRM or media relay.
                        val headers = link.getAllHeaders().mapKeys { it.key.lowercase() }
                        val ua = headers["user-agent"].orEmpty()
                        val ref = headers["referer"].orEmpty()
                        val origin = headers["origin"].orEmpty()
                        count(formats, link.type.name)
                        if (link.type !in setOf(ExtractorLinkType.VIDEO, ExtractorLinkType.M3U8)) count(reasons, "Format")
                        if (!link.url.startsWith("https://")) count(reasons, "HTTPS")
                        if (link.audioTracks.isNotEmpty()) count(reasons, "Ek ses")
                        if (!link.extractorData.isNullOrBlank()) count(reasons, "Ek oynatma verisi")
                        if (!headers.keys.all { it in mediaHeaderNames }) {
                            count(reasons, "Ek HTTP basliklari")
                            // Report only known header names, never header values or custom names.
                            val known = setOf("accept", "accept-language", "accept-encoding", "cache-control", "pragma", "origin", "cookie", "authorization", "range", "host", "connection", "content-type", "x-requested-with", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest", "sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform")
                            headers.keys.filter { it !in mediaHeaderNames }.map { if (it in known) it else "diger" }.distinct().forEach { count(extraHeaderTypes, it) }
                        }
                        if (!headers.values.all { it.length <= 512 && it.all { c -> c.code in 32..126 } }) count(reasons, "Baslik bicimi")
                        if (ref.isNotEmpty() && !ref.startsWith("https://")) count(reasons, "Referer bicimi")
                        if (!validMediaOrigin(origin)) count(reasons, "Origin bicimi")
                        if (link.type in setOf(ExtractorLinkType.VIDEO, ExtractorLinkType.M3U8) &&
                            link.url.startsWith("https://") && link.audioTracks.isEmpty() &&
                            link.extractorData.isNullOrBlank() &&
                            headers.keys.all { it in mediaHeaderNames } &&
                            headers.values.all { it.length <= 512 && it.all { c -> c.code in 32..126 } } &&
                            (ref.isEmpty() || ref.startsWith("https://")) && validMediaOrigin(origin)) {
                            results.add(JSONObject().put("url", link.url).put("name", link.name).put("type", link.type.name).put("quality", link.quality).put("agent", ua).put("referer", ref).put("origin", origin))
                            firstAccepted.complete(Unit)
                        }
                    })
                }
                var partial = false
                if (fastFirst) {
                    coroutineScope {
                        val worker = launch { collectLinks() }
                        select<Unit> {
                            worker.onJoin { }
                            firstAccepted.onAwait {
                                if (worker.isActive) {
                                    partial = true
                                    worker.cancel()
                                }
                            }
                        }
                    }
                } else collectLinks()
                val accepted = synchronized(results) { results.toList() }
                if (accepted.isEmpty()) {
                    val typesText = formats.entries.sortedBy { it.key }.joinToString(", ") { "${it.key}:${it.value.get()}" }.ifEmpty { "yok" }
                    val reasonsText = reasons.entries.sortedBy { it.key }.joinToString(", ") { "${it.key}:${it.value.get()}" }.ifEmpty { "yok" }
                    val extraText = extraHeaderTypes.entries.sortedBy { it.key }.joinToString(", ") { "${it.key}:${it.value.get()}" }.ifEmpty { "yok" }
                    return JSONObject().put("error", "Medya teshis: kaynak ${seen.get()}; format: $typesText; uyumsuzluk: $reasonsText; baslik turleri: $extraText")
                }
                return JSONObject().put("streams", JSONArray(accepted)).put("partial", partial)
            }
            else -> error("Unsupported endpoint")
        }
    }
}
