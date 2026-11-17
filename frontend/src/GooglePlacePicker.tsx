import { useEffect, useRef, useState, type FormEvent } from "react";

type Region = { name: string; places: string[]; lat: number; lng: number };
type PlaceResult = { id?: string; displayName?: string; formattedAddress?: string; location?: { lat: () => number; lng: () => number } };
type Props = {
  destination: string;
  regions: Region[];
  selectedRegion: Region;
  selectedPlaces: string[];
  onRegionChange: (name: string) => void;
  onAddPlace: (name: string) => void;
};

declare global {
  interface Window {
    google?: any;
    __routeCraftGoogleMapsReady?: () => void;
    __routeCraftGoogleMapsPromise?: Promise<any>;
  }
}

function loadGoogleMaps(apiKey: string): Promise<any> {
  if (window.google?.maps?.importLibrary) return Promise.resolve(window.google);
  if (window.__routeCraftGoogleMapsPromise) return window.__routeCraftGoogleMapsPromise;

  window.__routeCraftGoogleMapsPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&loading=async&callback=__routeCraftGoogleMapsReady`;
    script.async = true;
    script.onerror = () => reject(new Error("Google 지도 스크립트를 불러오지 못했습니다. API 키와 허용 도메인을 확인해 주세요."));
    window.__routeCraftGoogleMapsReady = () => resolve(window.google);
    document.head.appendChild(script);
  });
  return window.__routeCraftGoogleMapsPromise;
}

export default function GooglePlacePicker({ destination, regions, selectedRegion, selectedPlaces, onRegionChange, onAddPlace }: Props) {
  const mapElement = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const regionMarkersRef = useRef<any[]>([]);
  const resultMarkersRef = useRef<any[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [mapError, setMapError] = useState("");
  const [searchError, setSearchError] = useState("");
  const [searching, setSearching] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  useEffect(() => {
    if (!apiKey || !mapElement.current) return;
    let cancelled = false;
    loadGoogleMaps(apiKey).then(async (google) => {
      const maps = await google.maps.importLibrary("maps");
      if (cancelled || !mapElement.current) return;
      const map = new maps.Map(mapElement.current, {
        center: { lat: selectedRegion.lat, lng: selectedRegion.lng }, zoom: 13,
        gestureHandling: "greedy", mapTypeControl: false, streetViewControl: false, fullscreenControl: true,
      });
      mapRef.current = map;
      setMapReady(true);
    }).catch((error: unknown) => {
      if (!cancelled) setMapError(error instanceof Error ? error.message : "Google 지도를 불러오지 못했습니다.");
    });
    return () => { cancelled = true; };
  }, [apiKey]);

  useEffect(() => {
    if (!mapRef.current || !mapReady) return;
    regionMarkersRef.current.forEach((marker) => marker.setMap(null));
    regionMarkersRef.current = regions.map((region) => {
      const marker = new window.google.maps.Marker({
        map: mapRef.current, position: { lat: region.lat, lng: region.lng }, title: region.name,
      });
      marker.addListener("click", () => onRegionChange(region.name));
      return marker;
    });
    return () => regionMarkersRef.current.forEach((marker) => marker.setMap(null));
  }, [regions, mapReady, onRegionChange]);

  useEffect(() => {
    mapRef.current?.panTo({ lat: selectedRegion.lat, lng: selectedRegion.lng });
    mapRef.current?.setZoom(13);
  }, [selectedRegion]);

  const searchPlaces = async (event: FormEvent) => {
    event.preventDefault();
    if (!query.trim() || !apiKey) return;
    setSearching(true);
    setSearchError("");
    setResults([]);
    resultMarkersRef.current.forEach((marker) => marker.setMap(null));
    resultMarkersRef.current = [];
    try {
      const google = await loadGoogleMaps(apiKey);
      const placesLibrary = await google.maps.importLibrary("places");
      const response = await placesLibrary.Place.searchByText({
        textQuery: `${query.trim()}, ${destination}`,
        fields: ["id", "displayName", "formattedAddress", "location"],
        maxResultCount: 6,
        locationBias: mapRef.current?.getCenter(),
      });
      const places = (response.places ?? []) as PlaceResult[];
      setResults(places);
      if (!places.length) setSearchError("검색 결과가 없습니다. 다른 이름으로 검색해 보세요.");
      resultMarkersRef.current = places.filter((place) => place.location).map((place) => {
        const marker = new google.maps.Marker({ map: mapRef.current, position: place.location, title: place.displayName });
        marker.addListener("click", () => place.displayName && onAddPlace(place.displayName));
        return marker;
      });
      const locatedPlaces = places.filter((place) => place.location);
      if (locatedPlaces.length) {
        const bounds = new google.maps.LatLngBounds();
        locatedPlaces.forEach((place) => place.location && bounds.extend(place.location));
        mapRef.current?.fitBounds(bounds);
      }
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "장소 검색에 실패했습니다. Places API 설정을 확인해 주세요.");
    } finally {
      setSearching(false);
    }
  };

  return <div className="google-map-panel">
    {apiKey ? <div ref={mapElement} className="google-map-canvas" aria-label={`${destination} Google 지도`} /> : <div className="google-map-unconfigured"><span className="map-pin-icon">⌖</span><strong>Google 지도를 연결해 주세요</strong><p>frontend/.env.local에 Google Maps API 키를 설정하면 실제 지도가 표시됩니다.</p></div>}
    {mapError && <p className="google-map-error">{mapError}</p>}
    <div className="map-region-chips" aria-label="지도 지역 선택">{regions.map((region) => <button type="button" key={region.name} className={region.name === selectedRegion.name ? "active" : ""} onClick={() => onRegionChange(region.name)}>{region.name}</button>)}</div>
    <form className="google-place-search" onSubmit={(event) => void searchPlaces(event)}>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`${destination} 장소 검색`} aria-label="Google 장소 검색" />
      <button type="submit" disabled={!apiKey || searching || !query.trim()}>{searching ? "검색 중" : "검색"}</button>
    </form>
    {searchError && <p className="google-map-error">{searchError}</p>}
    {results.length > 0 && <div className="google-place-results" aria-live="polite">{results.map((place, index) => {
      const placeName = place.displayName ?? "이름 없는 장소";
      const added = selectedPlaces.includes(placeName);
      return <button type="button" key={place.id ?? `${placeName}-${index}`} className={added ? "added" : ""} onClick={() => onAddPlace(placeName)}><span><strong>{placeName}</strong><small>{place.formattedAddress}</small></span><b>{added ? "추가됨" : "+ 추가"}</b></button>;
    })}</div>}
  </div>;
}
