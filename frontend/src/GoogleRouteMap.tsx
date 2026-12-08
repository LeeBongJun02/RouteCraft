import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "./GooglePlacePicker";

type RoutePlace = { name: string; plannedTime?: string; notes?: string };
type Props = {
  destination: string;
  startDate: string;
  transport: string;
  hotelAddress?: string;
  places: RoutePlace[];
};
type RouteLegSummary = { from: string; to: string; durationMillis?: number; distanceMeters?: number; googleMapsUrl?: string; isEstimate?: boolean };

function isJapanDestination(destination: string): boolean {
  return /japan|\u65e5\u672c|\u6771\u4eac|\u5927\u962a|\u4eac\u90fd|\u798f\u5ca1|\u672d\u5e4c|\u6a2a\u6d5c|\u540d\u53e4\u5c4b|\u795e\u6238|\u5e83\u5cf6|\u5948\u826f|\u6c96\u7e04|\u9577\u5d0e|\u91d1\u6ca2|\u4ed9\u53f0|\u7bb1\u6839|\u65e5\u5149|\u938c\u5009|\u5343\u8449|\u57fc\u7389|\u5ddd\u5d0e|tokyo|osaka|kyoto|fukuoka|sapporo|yokohama|nagoya|kobe|hiroshima|nara|okinawa|naha|nagasaki|kanazawa|sendai|hakone|nikko|kamakura|chiba|saitama|kawasaki/i.test(destination);
}

function coordinateOf(location: any): string {
  const lat = typeof location?.lat === "function" ? location.lat() : location?.lat;
  const lng = typeof location?.lng === "function" ? location.lng() : location?.lng;
  return `${lat},${lng}`;
}

function coordinatesOf(location: any): { lat: number; lng: number } {
  return {
    lat: typeof location?.lat === "function" ? location.lat() : Number(location?.lat),
    lng: typeof location?.lng === "function" ? location.lng() : Number(location?.lng),
  };
}

function isKoreaLocation(location: any): boolean {
  const { lat, lng } = coordinatesOf(location);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 33 && lat <= 39.5 && lng >= 124.5 && lng <= 132;
}

function straightLineDistanceMeters(from: any, to: any): number {
  const start = coordinatesOf(from);
  const end = coordinatesOf(to);
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const deltaLat = radians(end.lat - start.lat);
  const deltaLng = radians(end.lng - start.lng);
  const value = Math.sin(deltaLat / 2) ** 2
    + Math.cos(radians(start.lat)) * Math.cos(radians(end.lat)) * Math.sin(deltaLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function formatDuration(durationMillis?: number): string {
  if (durationMillis == null || !Number.isFinite(durationMillis)) return "시간 정보 없음";
  const minutes = Math.max(1, Math.round(durationMillis / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}시간 ${minutes % 60}분` : `${minutes}분`;
}

function formatDistance(distanceMeters?: number): string {
  if (distanceMeters == null || !Number.isFinite(distanceMeters)) return "거리 정보 없음";
  return distanceMeters >= 1000 ? `${(distanceMeters / 1000).toFixed(1)}km` : `${Math.round(distanceMeters)}m`;
}

function departureTimeFor(place: RoutePlace, startDate: string): Date | undefined {
  const time = place.plannedTime?.match(/^(\d{1,2}):(\d{2})$/);
  if (!time || !startDate) return undefined;
  const departure = new Date(`${startDate}T${time[1].padStart(2, "0")}:${time[2]}:00`);
  if (!Number.isFinite(departure.getTime())) return undefined;
  const visitMinutes = Number(place.notes?.match(/방문 약\s*(\d+)\s*분/)?.[1] ?? 0);
  departure.setMinutes(departure.getMinutes() + visitMinutes);
  return departure;
}

export default function GoogleRouteMap({ destination, startDate, transport, hotelAddress, places }: Props) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const overlays = useRef<any[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [legs, setLegs] = useState<RouteLegSummary[]>([]);
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const placesKey = JSON.stringify(places.map(({ name, plannedTime, notes }) => ({ name, plannedTime, notes })));
  const mode = transport === "대중교통" ? "TRANSIT" : transport === "도보" ? "WALKING" : "DRIVING";
  const modeLabel = mode === "TRANSIT" ? "대중교통" : mode === "WALKING" ? "도보" : "자동차";
  const japanDestination = isJapanDestination(destination);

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
    setError(""); setLegs([]); setLoading(places.length + (hotelAddress?.trim() ? 1 : 0) > 1);

    void (async () => {
      const google = await loadGoogleMaps(apiKey);
      const placesLibrary = await google.maps.importLibrary("places");
      const requestedPlaces = JSON.parse(placesKey) as RoutePlace[];
      const searchPlaces: Array<{ place: RoutePlace; isHotel: boolean }> = [
        ...(hotelAddress?.trim() ? [{ place: { name: hotelAddress.trim(), plannedTime: "09:00" }, isHotel: true }] : []),
        ...requestedPlaces.map((place) => ({ place, isHotel: false })),
      ];
      const locations: Array<{ location: any; name: string; placeId?: string; place: RoutePlace; isHotel: boolean; countryCode?: string }> = [];
      for (const { place, isHotel } of searchPlaces) {
        const { places: matches = [] } = await placesLibrary.Place.searchByText({
          textQuery: `${place.name}, ${destination}`, fields: ["id", "displayName", "location", "addressComponents"], maxResultCount: 1,
        });
        if (cancelled) return;
        const match = matches[0];
        if (match?.location) locations.push({ location: match.location, name: place.name, placeId: match.id, place, isHotel, countryCode: match.addressComponents?.find((component: any) => component.types?.includes("country"))?.shortText });
      }
      if (cancelled) return;
      if (!locations.length) {
        setError(places.length ? "선택한 장소의 지도 위치를 찾지 못했습니다." : "이 날짜에 등록된 방문 장소가 없습니다.");
        setLoading(false);
        return;
      }

      const bounds = new google.maps.LatLngBounds();
      locations.forEach(({ location, name, isHotel }, index) => {
        bounds.extend(location);
        overlays.current.push(new google.maps.Marker({
          map: map.current, position: location, title: name,
          label: { text: isHotel ? "H" : String(index + (hotelAddress?.trim() ? 0 : 1)), color: "#ffffff", fontWeight: "700" },
        }));
      });

      const routeLocations = locations.map(({ location, placeId }) => placeId
        ? new placesLibrary.Place({ id: placeId })
        : location);
      const routePoints = hotelAddress?.trim() && locations[0]?.isHotel
        ? [...locations, locations[0]]
        : locations;
      const routePointRefs = hotelAddress?.trim() && locations[0]?.isHotel
        ? [...routeLocations, routeLocations[0]]
        : routeLocations;
      const summaries: RouteLegSummary[] = [];
      const koreaVehicleFallback = mode === "DRIVING" && routePoints.length > 1 && routePoints.every((point) => isKoreaLocation(point.location));
      const routeCountryCodes = locations.map(({ countryCode }) => countryCode?.toUpperCase()).filter(Boolean);
      const japanRoute = japanDestination || (routeCountryCodes.length > 0 && routeCountryCodes.every((countryCode) => countryCode === "JP"));
      if (japanRoute) {
        const travelMode = mode === "TRANSIT" ? "transit" : mode === "WALKING" ? "walking" : "driving";
        for (let index = 0; index < routePoints.length - 1; index += 1) {
          const origin = coordinateOf(routePoints[index].location);
          const destinationCoordinate = coordinateOf(routePoints[index + 1].location);
          summaries.push({
            from: routePoints[index].name,
            to: routePoints[index + 1].name,
            googleMapsUrl: `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destinationCoordinate)}&travelmode=${travelMode}`,
          });
        }
      } else if (koreaVehicleFallback) {
        for (let index = 0; index < routePoints.length - 1; index += 1) {
          const from = routePoints[index].location;
          const to = routePoints[index + 1].location;
          const directMeters = straightLineDistanceMeters(from, to);
          // Inflate straight-line distance for urban road detours, then estimate at a conservative city speed.
          const estimatedRoadMeters = directMeters * 1.35;
          const estimatedMinutes = Math.max(3, Math.round(estimatedRoadMeters / (25_000 / 60)));
          const polyline = new google.maps.Polyline({
            path: [from, to], map: map.current, geodesic: true,
            strokeColor: "#73839a", strokeOpacity: 0,
            icons: [{ icon: { path: google.maps.SymbolPath.CIRCLE, scale: 2, fillColor: "#73839a", fillOpacity: 0.8, strokeOpacity: 0 }, offset: "0", repeat: "12px" }],
          });
          overlays.current.push(polyline);
          summaries.push({
            from: routePoints[index].name, to: routePoints[index + 1].name,
            durationMillis: estimatedMinutes * 60_000, distanceMeters: estimatedRoadMeters, isEstimate: true,
          });
        }
      } else if (locations.length > 1 && mode === "TRANSIT") {
        const routesLibrary = await google.maps.importLibrary("routes");
        // Transit routes do not support intermediate waypoints; request each consecutive leg.
        for (let index = 0; index < routePoints.length - 1; index += 1) {
          const departureTime = departureTimeFor(routePoints[index].place, startDate);
          const request: Record<string, unknown> = {
            origin: routePointRefs[index], destination: routePointRefs[index + 1], travelMode: "TRANSIT",
            fields: ["path", "legs", "distanceMeters", "durationMillis"],
          };
          if (departureTime) request.departureTime = departureTime;
          const response = await routesLibrary.Route.computeRoutes(request);
          if (cancelled) return;
          const route = response.routes?.[0];
          if (!route) {
            summaries.push({ from: routePoints[index].name, to: routePoints[index + 1].name });
            continue;
          }
          route.createPolylines().forEach((polyline: any) => { polyline.setMap(map.current); overlays.current.push(polyline); });
          summaries.push({ from: routePoints[index].name, to: routePoints[index + 1].name,
            durationMillis: route.durationMillis ?? route.legs?.[0]?.durationMillis,
            distanceMeters: route.distanceMeters ?? route.legs?.[0]?.distanceMeters });
          route.path?.forEach((point: any) => bounds.extend(point));
        }
      } else if (routePoints.length > 1) {
        const routesLibrary = await google.maps.importLibrary("routes");
        const response = await routesLibrary.Route.computeRoutes({
          origin: routePointRefs[0], destination: routePointRefs[routePointRefs.length - 1],
          intermediates: routePointRefs.slice(1, -1).map((location: any) => ({ location })),
          travelMode: mode, fields: ["path", "legs", "distanceMeters", "durationMillis"],
        });
        if (cancelled) return;
        const route = response.routes?.[0];
        if (!route) throw new Error("Google에서 이동 경로를 찾지 못했습니다.");
        route.createPolylines().forEach((polyline: any) => { polyline.setMap(map.current); overlays.current.push(polyline); });
        route.legs?.forEach((leg: any, index: number) => summaries.push({
          from: routePoints[index].name, to: routePoints[index + 1].name,
          durationMillis: leg.durationMillis, distanceMeters: leg.distanceMeters,
        }));
        route.path?.forEach((point: any) => bounds.extend(point));
      }

      if (cancelled) return;
      setLegs(summaries);
      if (locations.length === 1) { map.current.setCenter(locations[0].location); map.current.setZoom(14); }
      else map.current.fitBounds(bounds, 48);
    })().catch((reason) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : "실제 경로를 불러오지 못했습니다. Routes API 설정을 확인해 주세요.");
    }).finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; overlays.current.forEach((overlay) => overlay.setMap(null)); };
  }, [apiKey, destination, places.length, placesKey, mode, startDate, hotelAddress, mapReady, japanDestination]);

  const totalDuration = legs.reduce((total, leg) => total + (leg.durationMillis ?? 0), 0);
  const totalDistance = legs.reduce((total, leg) => total + (leg.distanceMeters ?? 0), 0);

  return <div className="route-map-details">
    <div className="route-map-canvas" ref={element} aria-label="선택 날짜의 Google 지도 실제 이동 경로">
      {(!apiKey || error) && <div className="route-map-fallback">{error || "지도 API 키를 설정하면 방문 장소 경로를 표시합니다."}</div>}
    </div>
    {loading && <p className="route-map-status" role="status"><span className="ai-loading-spinner"/> {japanDestination ? "Google Maps에서 장소 위치를 확인하고 있어요." : `Google Maps에서 실제 ${modeLabel} 경로와 이동시간을 확인하고 있어요.`}</p>}
    {error && apiKey && <p className="route-map-status route-map-error">경로를 표시하지 못했습니다. {error} {!japanDestination && "Google Cloud에서 Routes API 사용 설정과 할당량도 확인해 주세요."}</p>}
    {!loading && legs.length > 0 && <div className="route-leg-list">
      {!legs.some((leg) => leg.googleMapsUrl) && <div className="route-total"><span>{modeLabel} 총 이동시간{legs.some((leg) => leg.isEstimate) ? " (추정)" : ""}</span><strong>{formatDuration(totalDuration)}</strong><span>총 거리 {formatDistance(totalDistance)}</span></div>}
      {legs.map((leg, index) => <div className={`route-leg-row${leg.googleMapsUrl ? " japan-route-leg" : ""}`} key={`${leg.from}-${leg.to}-${index}`}><span>{leg.from} → {leg.to}</span>{leg.googleMapsUrl ? <a href={leg.googleMapsUrl} target="_blank" rel="noopener noreferrer">구글 맵으로 상세 경로 보기</a> : <><strong>{leg.isEstimate ? `약 ${formatDuration(leg.durationMillis)}` : formatDuration(leg.durationMillis)}</strong><small>{formatDistance(leg.distanceMeters)}{leg.isEstimate ? " (추정)" : ""}</small></>}</div>)}
      {legs.some((leg) => leg.googleMapsUrl) && <small className="route-time-note">일본의 대중교통 환승 정보는 Google Maps에서 확인해 주세요.</small>}
      {legs.some((leg) => leg.isEstimate) && <small className="route-time-note">국내 차량·택시 구간은 직선거리를 바탕으로 도로 우회와 도심 평균 속도를 반영한 추정치입니다. 실제 경로와 시간은 Google Maps에서 확인해 주세요.</small>}
      {!japanDestination && mode === "TRANSIT" && <small className="route-time-note">대중교통은 각 장소의 방문 예정 시간과 체류 시간을 기준으로 조회했습니다.</small>}
    </div>}
  </div>;
}
