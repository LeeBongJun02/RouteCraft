package com.routecraft.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

/** Retrieves real directed travel costs for itinerary ordering. */
@Service
public class GoogleRouteMatrixService {
    private static final Logger log = LoggerFactory.getLogger(GoogleRouteMatrixService.class);
    private static final int TRANSIT_ELEMENT_LIMIT = 100;
    private final RestClient client;
    private final ObjectMapper mapper;
    private final String apiKey;

    public GoogleRouteMatrixService(RestClient.Builder builder, ObjectMapper mapper,
                                    @Value("${routecraft.google.routes-api-key:}") String apiKey) {
        this.client = builder.baseUrl("https://routes.googleapis.com").build();
        this.mapper = mapper;
        this.apiKey = apiKey;
    }

    public Matrix calculate(String destination, List<String> placeNames, String transport,
                            LocalDate travelDate, String notes) {
        int count = placeNames.size();
        double[][] minutes = new double[count][count];
        int[][] distances = new int[count][count];
        for (int i = 0; i < count; i++) {
            java.util.Arrays.fill(minutes[i], Double.POSITIVE_INFINITY);
            minutes[i][i] = 0;
        }
        if (count < 2) return new Matrix(minutes, distances, null);
        if (apiKey == null || apiKey.isBlank()) {
            return new Matrix(minutes, distances, "Google Routes API 서버 키가 설정되지 않아 AI 초안 순서를 유지했습니다.");
        }

        String travelMode = transport.equals("대중교통") ? "TRANSIT" : transport.equals("도보") ? "WALK" : "DRIVE";
        int elementLimit = travelMode.equals("TRANSIT") ? TRANSIT_ELEMENT_LIMIT : 625;
        int rowsPerRequest = Math.max(1, Math.min(elementLimit / count, 50 - count));
        List<Map<String, Object>> destinations = placeNames.stream()
                .map(name -> waypoint(name, destination)).toList();
        try {
            for (int start = 0; start < count; start += rowsPerRequest) {
                int end = Math.min(count, start + rowsPerRequest);
                List<Map<String, Object>> origins = placeNames.subList(start, end).stream()
                        .map(name -> waypoint(name, destination)).toList();
                Map<String, Object> body = new java.util.LinkedHashMap<>();
                body.put("origins", origins);
                body.put("destinations", destinations);
                body.put("travelMode", travelMode);
                if (travelMode.equals("DRIVE")) body.put("routingPreference", "TRAFFIC_UNAWARE");
                if (travelMode.equals("TRANSIT")) {
                    body.put("departureTime", travelDate.atTime(9, 0).atZone(zoneFor(destination))
                            .format(DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ssXXX")));
                    if (notes != null && notes.contains("걷")) {
                        body.put("transitPreferences", Map.of("routingPreference", "LESS_WALKING"));
                    }
                }
                JsonNode response = client.post().uri("/distanceMatrix/v2:computeRouteMatrix")
                        .header("X-Goog-Api-Key", apiKey)
                        .header("X-Goog-FieldMask", "originIndex,destinationIndex,status,condition,distanceMeters,duration")
                        .body(body).retrieve().body(JsonNode.class);
                if (response == null || !response.isArray()) throw new IllegalStateException("Empty route matrix response");
                for (JsonNode element : response) {
                    int origin = start + element.path("originIndex").asInt(-1);
                    int target = element.path("destinationIndex").asInt(-1);
                    if (origin < start || origin >= end || target < 0 || target >= count
                            || !"ROUTE_EXISTS".equals(element.path("condition").asText())) continue;
                    String duration = element.path("duration").asText("");
                    double seconds = parseDurationSeconds(duration);
                    if (Double.isFinite(seconds)) minutes[origin][target] = Math.ceil(seconds / 60.0);
                    distances[origin][target] = element.path("distanceMeters").asInt(0);
                }
            }
            return new Matrix(minutes, distances, null);
        } catch (RestClientResponseException exception) {
            String apiMessage = "";
            try { apiMessage = mapper.readTree(exception.getResponseBodyAsString()).path("error").path("message").asText(""); }
            catch (Exception ignored) { }
            log.warn("Google Routes matrix failed: status={}, message={}", exception.getStatusCode().value(), apiMessage);
            String reason = switch (exception.getStatusCode().value()) {
                case 400 -> "Google Routes가 요청을 거부했습니다. 여행 날짜, 이동수단, 장소 정보를 확인해 주세요.";
                case 403 -> "Google Cloud에서 Routes API 사용 설정, 결제, 서버 키 권한을 확인해 주세요.";
                case 429 -> "Google Routes 요청 한도 또는 결제 설정을 확인해 주세요.";
                default -> "Google Routes에서 이동시간 행렬을 가져오지 못했습니다.";
            };
            if (!apiMessage.isBlank()) reason += " Google 응답: " + apiMessage.substring(0, Math.min(240, apiMessage.length()));
            reason += " (HTTP " + exception.getStatusCode().value() + ") AI 초안 순서를 유지했습니다.";
            return new Matrix(minutes, distances, reason);
        } catch (Exception exception) {
            log.warn("Google Routes matrix could not be processed", exception);
            return new Matrix(minutes, distances, "Google Routes 이동시간을 처리하지 못해 AI 초안 순서를 유지했습니다.");
        }
    }

    private Map<String, Object> waypoint(String placeName, String destination) {
        return Map.of("waypoint", Map.of("address", placeName + ", " + destination));
    }

    private double parseDurationSeconds(String duration) {
        if (duration == null || !duration.endsWith("s")) return Double.NaN;
        try { return Double.parseDouble(duration.substring(0, duration.length() - 1)); }
        catch (NumberFormatException ignored) { return Double.NaN; }
    }

    private ZoneId zoneFor(String destination) {
        String normalized = destination.toLowerCase();
        if (normalized.contains("tokyo") || normalized.contains("도쿄") || normalized.contains("일본")) return ZoneId.of("Asia/Tokyo");
        if (normalized.contains("seoul") || normalized.contains("서울") || normalized.contains("korea") || normalized.contains("한국")) return ZoneId.of("Asia/Seoul");
        if (normalized.contains("london") || normalized.contains("런던")) return ZoneId.of("Europe/London");
        if (normalized.contains("paris") || normalized.contains("파리")) return ZoneId.of("Europe/Paris");
        if (normalized.contains("new york") || normalized.contains("뉴욕")) return ZoneId.of("America/New_York");
        return ZoneId.systemDefault();
    }

    public record Matrix(double[][] minutes, int[][] distancesMeters, String warning) {
        public boolean isAvailable() { return warning == null; }
        public boolean hasRoute(int from, int to) { return Double.isFinite(minutes[from][to]); }
    }
}
