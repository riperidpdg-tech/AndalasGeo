from typing import Any, Dict, List, Optional
import urllib.parse
import urllib.request
import json


class AndalasGeoClient:
    """Lightweight zero-dependency Python SDK for the AndalasGeo API."""

    def __init__(self, base_url: str, api_key: Optional[str] = None) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key

    def _request(self, method: str, path: str, body: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(f"{self.base_url}{path}", data=data, headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def route(self, waypoints: List[Dict[str, float]], profile: str = "car", avoid_tolls: bool = False) -> Dict[str, Any]:
        return self._request("POST", "/route", {"waypoints": waypoints, "profile": profile, "avoidTolls": avoid_tolls})

    def matrix(self, locations: List[Dict[str, float]], labels: Optional[List[str]] = None, profile: str = "car") -> Dict[str, Any]:
        payload: Dict[str, Any] = {"locations": locations, "profile": profile}
        if labels:
            payload["labels"] = labels
        return self._request("POST", "/matrix", payload)

    def optimize(self, depot: Dict[str, Any], stops: List[Dict[str, Any]], vehicles: int = 2, profile: str = "car", round_trip: bool = True) -> Dict[str, Any]:
        return self._request("POST", "/optimize", {
            "depot": depot,
            "stops": stops,
            "vehicles": vehicles,
            "profile": profile,
            "roundTrip": round_trip,
        })

    def autocomplete(self, query: str, limit: int = 6) -> Dict[str, Any]:
        qs = urllib.parse.urlencode({"q": query, "limit": limit})
        return self._request("GET", f"/autocomplete?{qs}")

    def reverse_geocode(self, lng: float, lat: float) -> Dict[str, Any]:
        qs = urllib.parse.urlencode({"lng": lng, "lat": lat})
        return self._request("GET", f"/reverse?{qs}")
