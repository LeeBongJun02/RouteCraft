import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "./GooglePlacePicker";

type HotelResult = {
  id?: string;
  displayName?: string;
  formattedAddress?: string;
  location?: { lat: () => number; lng: () => number };
};

type Props = {
  destination: string;
  isSaving?: boolean;
  onClose: () => void;
  onSelect: (address: string) => void;
};

export default function HotelPickerModal({ destination, isSaving = false, onClose, onSelect }: Props) {
  const mapElement = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<HotelResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [mapReady, setMapReady] = useState(false);
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const japan = /japan|일본|日本|tokyo|도쿄|東京|osaka|오사카|大阪|kyoto|교토|京都|fukuoka|후쿠오카|福岡|sapporo|삿포로|札幌/i.test(destination);

  useEffect(() => {
    if (!apiKey || !mapElement.current) return;
    let cancelled = false;
    void loadGoogleMaps(apiKey).then(async (google) => {
      const maps = await google.maps.importLibrary("maps");
      if (cancelled || !mapElement.current) return;
      mapRef.current = new maps.Map(mapElement.current, {
        center: japan ? { lat: 35.6762, lng: 139.6503 } : { lat: 37.5665, lng: 126.978 },
        zoom: 11, gestureHandling: "greedy", mapTypeControl: false, streetViewControl: false, fullscreenControl: true,
      });
      setMapReady(true);
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "지도를 불러오지 못했습니다."));
    return () => {
      cancelled = true;
      markersRef.current.forEach((marker) => marker.setMap(null));
    };
  }, [apiKey, japan]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [onClose]);

  const searchHotels = async () => {
    if (!apiKey || !query.trim() || !mapReady) return;
    setLoading(true); setError(""); setResults([]);
    markersRef.current.forEach((marker) => marker.setMap(null));
    markersRef.current = [];
    try {
      const google = await loadGoogleMaps(apiKey);
      const placesLibrary = await google.maps.importLibrary("places");
      const center = mapRef.current?.getCenter();
      const response = await placesLibrary.Place.searchByText({
        textQuery: `${query.trim()}, ${destination}`,
        fields: ["id", "displayName", "formattedAddress", "location"],
        maxResultCount: 6,
        ...(center ? { locationBias: { center, radius: 18000 } } : {}),
      });
      const places = (response.places ?? []) as HotelResult[];
      setResults(places);
      markersRef.current = places.filter((place) => place.location).map((place) => new google.maps.Marker({
        map: mapRef.current, position: place.location, title: place.displayName ?? "숙소",
      }));
      const located = places.filter((place) => place.location);
      if (located.length) {
        const bounds = new google.maps.LatLngBounds();
        located.forEach((place) => place.location && bounds.extend(place.location));
        mapRef.current?.fitBounds(bounds, 48);
      } else if (!places.length) setError("검색 결과가 없습니다. 숙소 이름이나 주소로 다시 검색해 주세요.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "숙소 검색에 실패했습니다. Places API 설정을 확인해 주세요.");
    } finally { setLoading(false); }
  };

  return <div className="hotel-modal-backdrop" onClick={onClose}>
    <section className="hotel-modal" role="dialog" aria-modal="true" aria-labelledby="hotel-modal-title" onClick={(event) => event.stopPropagation()}>
      <header className="hotel-modal-header"><div><span className="eyebrow">{destination}</span><h2 id="hotel-modal-title">숙소 선택</h2><p>숙소 이름이나 주소를 검색해 지도에서 골라 주세요.</p></div><button type="button" className="hotel-modal-close" aria-label="닫기" onClick={onClose}>×</button></header>
      <form className="hotel-search-form" onSubmit={(event) => { event.preventDefault(); void searchHotels(); }}><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="숙소 이름 또는 주소 검색" aria-label="숙소 이름 또는 주소" required/><button type="submit" className="primary-button" disabled={!query.trim() || loading || !mapReady}>{loading ? "검색 중…" : "검색"}</button></form>
      {!apiKey && <p className="hotel-picker-error">Google Maps API 키가 설정되지 않았습니다.</p>}
      <div className="hotel-picker-map" ref={mapElement} aria-label="숙소 위치 지도" />
      {error && <p className="hotel-picker-error">{error}</p>}
      <div className="hotel-results" aria-live="polite">{loading && <p className="muted-copy">숙소를 검색하고 있어요…</p>}{results.map((place, index) => <article className="hotel-result" key={place.id ?? `${place.displayName}-${index}`}><div><strong>{place.displayName ?? "이름 없는 장소"}</strong><p>{place.formattedAddress ?? "주소 정보 없음"}</p></div><button type="button" className="secondary-button" disabled={isSaving || (!place.formattedAddress && !place.displayName)} onClick={() => onSelect(place.formattedAddress ?? place.displayName ?? "")}>{isSaving ? "저장 중…" : "이 숙소 선택"}</button></article>)}</div>
    </section>
  </div>;
}
