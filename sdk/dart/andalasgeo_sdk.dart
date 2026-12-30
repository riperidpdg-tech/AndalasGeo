import 'dart:convert';
import 'package:http/http.dart' as http;

class AndalasGeoClient {
  final String baseUrl;
  final String? apiKey;

  AndalasGeoClient({required this.baseUrl, this.apiKey});

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        if (apiKey != null) 'Authorization': 'Bearer $apiKey',
      };

  Future<Map<String, dynamic>> route({
    required List<Map<String, double>> waypoints,
    String profile = 'car',
    bool avoidTolls = false,
  }) async {
    final res = await http.post(
      Uri.parse('$baseUrl/route'),
      headers: _headers,
      body: jsonEncode({
        'waypoints': waypoints,
        'profile': profile,
        'avoidTolls': avoidTolls,
      }),
    );
    if (res.statusCode >= 400) {
      throw Exception('AndalasGeo route failed (${res.statusCode}): ${res.body}');
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<List<dynamic>> autocomplete(String query, {int limit = 6}) async {
    final uri = Uri.parse('$baseUrl/autocomplete').replace(
      queryParameters: {'q': query, 'limit': '$limit'},
    );
    final res = await http.get(uri, headers: _headers);
    if (res.statusCode >= 400) {
      throw Exception('AndalasGeo autocomplete failed (${res.statusCode})');
    }
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    return (data['results'] as List<dynamic>? ?? const []);
  }
}
