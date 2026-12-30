package id.andalasgeo.sdk

import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse

data class Coord(val lng: Double, val lat: Double)

enum class VehicleProfile(val apiValue: String) {
    CAR("car"),
    MOTORCYCLE("motorcycle"),
    TRUCK("truck")
}

class AndalasGeoClient(
    private val baseUrl: String,
    private val apiKey: String? = null
) {
    private val httpClient = HttpClient.newHttpClient()

    fun calculateRouteJson(waypoints: List<Coord>, profile: VehicleProfile = VehicleProfile.CAR): String {
        val wpJson = waypoints.joinToString(",") { "{\"lng\":${it.lng},\"lat\":${it.lat}}" }
        val payload = "{\"waypoints\":[$wpJson],\"profile\":\"${profile.apiValue}\"}"

        val builder = HttpRequest.newBuilder()
            .uri(URI.create("${baseUrl.trimEnd('/')}/route"))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(payload))

        if (!apiKey.isNullOrBlank()) {
            builder.header("Authorization", "Bearer $apiKey")
        }

        val response = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString())
        if (response.statusCode() >= 400) {
            throw IllegalStateException("AndalasGeo API error ${response.statusCode()}: ${response.body()}")
        }
        return response.body()
    }
}
