import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "./GooglePlacePicker";

type Props = { destination: string; places: Array<{ name: string }> };

export default function GoogleRouteMap({ destination, places }: Props) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const overlays = useRef<any[]>([]);
  const [error, setError] = useState("");
  const [mapReady, setMapReady] = useState(false);
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const names = places.map((place) => place.name).join("|");

  useEffect(() => {
    if (!apiKey || !element.current) return;
    let cancelled = false;
    loadGoogleMaps(apiKey).then(async (google) => {
      const maps = await google.maps.importLibrary("maps");
      if (cancelled || !element.current) return;
      map.current = new maps.Map(element.current, {
        center: { lat: 37.5665, lng: 126.978 }, zoom: 12, gestureHandling: "greedy",
        mapTypeControl: false, streetViewControl: false, fullscreenControl: true,
      });
      setMapReady(true);
    }).catch((reason) => setError(reason instanceof Error ? reason.message : "지도를 불러오지 못했습니다."));
    return () => { cancelled = true; };
  }, [apiKey]);

  useEffect(() => {
    if (!apiKey || !map.current || !mapReady) return;
    let cancelled = false;
    overlays.current.forEach((overlay) => overlay.setMap(null));
    overlays.current = [];
    loadGoogleMaps(apiKey).then(async (google) => {
      const placesLibrary = await google.maps.importLibrary("places");
      const locations: any[] = [];
      for (const name of names ? names.split("|") : []) {
        const { places: matches = [] } = await placesLibrary.Place.searchByText({
          textQuery: `${name}, ${destination}`, fields: ["displayName", "location"], maxResultCount: 1,
        });
        if (cancelled) return;
        const location = matches[0]?.location;
        if (location) locations.push({ location, name });
      }
      if (!locations.length || cancelled) return;
      const bounds = new google.maps.LatLngBounds();
      locations.forEach(({ location, name }, index) => {
        bounds.extend(location);
        overlays.current.push(new google.maps.Marker({
          map: map.current, position: location, title: name,
          label: { text: String(index + 1), color: "#ffffff", fontWeight: "700" },
        }));
      });
      if (locations.length > 1) overlays.current.push(new google.maps.Polyline({
        map: map.current, path: locations.map(({ location }) => location),
        strokeColor: "#2877e6", strokeOpacity: .85, strokeWeight: 4,
      }));
      if (locations.length === 1) {
        map.current.setCenter(locations[0].location);
        map.current.setZoom(14);
      } else {
        map.current.fitBounds(bounds, 48);
      }
    }).catch((reason) => setError(reason instanceof Error ? reason.message : "경로 위치를 불러오지 못했습니다."));
    return () => { cancelled = true; overlays.current.forEach((overlay) => overlay.setMap(null)); };
  }, [apiKey, destination, names, mapReady]);

  return <div className="route-map-canvas" ref={element} aria-label="선택 날짜의 Google 지도 경로">
    {(!apiKey || error) && <div className="route-map-fallback">{error || "지도 API 키를 설정하면 방문 장소 경로를 표시합니다."}</div>}
  </div>;
}
