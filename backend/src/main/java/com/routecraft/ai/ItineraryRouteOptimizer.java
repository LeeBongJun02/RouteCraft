package com.routecraft.ai;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import com.routecraft.ai.AiPlannerService.ItineraryRequest;
import com.routecraft.ai.AiPlannerService.RequestedPlace;
import com.routecraft.ai.AiPlannerService.ScheduledPlace;

/** Applies Google Routes travel costs to the AI's candidate day assignments and stop durations. */
@Service
public class ItineraryRouteOptimizer {
    private static final int DEFAULT_START_MINUTE = 9 * 60;
    private static final Pattern RETURN_TIME = Pattern.compile("(?:(오전|오후)\\s*)?(\\d{1,2})(?::([0-5]\\d)|\\s*시(?:\\s*([0-5]?\\d)\\s*분)?)");
    private final GoogleRouteMatrixService routes;

    public ItineraryRouteOptimizer(GoogleRouteMatrixService routes) { this.routes = routes; }

    public Itinerary optimize(AiPlannerService.Itinerary candidate, ItineraryRequest request) {
        Map<String, RequestedPlace> requestedByName = new HashMap<>();
        request.places().forEach(place -> requestedByName.put(place.name(), place));
        List<ScheduledPlace> normalized = candidate.places().stream().map(place -> {
            RequestedPlace requested = requestedByName.get(place.name());
            int day = requested != null && requested.preferredDay() != null ? requested.preferredDay() : place.dayNumber();
            return new ScheduledPlace(place.name(), day, place.plannedTime(), place.visitMinutes(), place.travelMinutesBefore(), place.reason());
        }).toList();

        String hotel = request.hotelAddress() == null ? "" : request.hotelAddress().trim();
        Integer returnDeadline = returnDeadline(request.notes());
        List<String> warnings = new ArrayList<>();
        if (returnDeadline != null && hotel.isBlank()) {
            warnings.add("숙소 복귀 시간은 입력했지만 숙소 위치가 없어 실제 복귀 이동시간을 계산할 수 없습니다. 숙소 주소를 입력해 주세요.");
        }

        List<ScheduledPlace> optimized = new ArrayList<>();
        boolean allRouteCostsAvailable = true;
        boolean constraintsMet = returnDeadline == null || !hotel.isBlank();
        for (int day = 1; day <= request.days(); day++) {
            final int currentDay = day;
            List<ScheduledPlace> dayPlaces = normalized.stream().filter(place -> place.dayNumber() == currentDay)
                    .sorted(Comparator.comparing(ScheduledPlace::plannedTime)).toList();
            if (dayPlaces.isEmpty()) continue;

            if (isJapanDestination(request.destination())) {
                allRouteCostsAvailable = false;
                warnings.add("\uC77C\uBCF8\uC740 Google Routes \uB300\uC911\uAD50\uD1B5 \uACBD\uB85C \uC870\uD68C\uB97C \uC9C0\uC6D0\uD558\uC9C0 \uC54A\uC544 AI \uCD08\uC548 \uC21C\uC11C\uB97C \uC720\uC9C0\uD588\uC2B5\uB2C8\uB2E4. \uC18C\uC694 \uC2DC\uAC04\uACFC \uC219\uC18C \uBCF5\uADC0 \uC2DC\uAC04\uC740 Google Maps \uC678\uBD80 \uACBD\uB85C \uBCF4\uAE30\uC5D0\uC11C \uD655\uC778\uD558\uC138\uC694.");
                optimized.addAll(dayPlaces);
                continue;
            }

            List<String> nodes = new ArrayList<>(dayPlaces.stream().map(ScheduledPlace::name).toList());
            int hotelIndex = -1;
            if (!hotel.isBlank()) { hotelIndex = nodes.size(); nodes.add(hotel); }
            GoogleRouteMatrixService.Matrix matrix = routes.calculate(request.destination(), nodes, request.transport(),
                    request.startDate().plusDays(day - 1), request.notes());
            if (!matrix.isAvailable()) {
                allRouteCostsAvailable = false;
                warnings.add(matrix.warning());
                optimized.addAll(dayPlaces);
                if (returnDeadline != null) constraintsMet = false;
                continue;
            }

            int[] order = bestOrder(dayPlaces, hotelIndex, matrix);
            if (order == null) {
                allRouteCostsAvailable = false;
                warnings.add(day + "일차의 일부 장소 간 이동경로를 찾지 못해 AI 초안 순서를 유지했습니다.");
                optimized.addAll(dayPlaces);
                if (returnDeadline != null) constraintsMet = false;
                continue;
            }

            int clock = DEFAULT_START_MINUTE;
            int previous = hotelIndex;
            for (int index : order) {
                int travel = previous < 0 ? 0 : (int) matrix.minutes()[previous][index];
                clock += travel;
                ScheduledPlace base = dayPlaces.get(index);
                optimized.add(new ScheduledPlace(base.name(), day, formatTime(clock), base.visitMinutes(), travel, base.reason()));
                clock += base.visitMinutes();
                previous = index;
            }
            if (returnDeadline != null && hotelIndex >= 0) {
                int returnMinutes = (int) matrix.minutes()[previous][hotelIndex];
                int returnAt = clock + returnMinutes;
                if (returnAt > returnDeadline) {
                    constraintsMet = false;
                    warnings.add(day + "일차는 Routes 이동시간과 방문시간을 합산하면 요청한 숙소 복귀 시각을 맞추기 어렵습니다. 예상 복귀는 " + formatTime(returnAt) + "입니다.");
                }
            }
        }

        optimized.sort(Comparator.comparingInt(ScheduledPlace::dayNumber).thenComparing(ScheduledPlace::plannedTime));
        String summary = candidate.summary();
        if (allRouteCostsAvailable) summary += " Google Routes 이동시간과 거리를 반영해 날짜별 방문 순서를 조정했습니다.";
        if (!warnings.isEmpty()) summary += " " + String.join(" ", warnings.stream().distinct().toList());
        return new Itinerary(summary, optimized, allRouteCostsAvailable, constraintsMet, warnings.stream().distinct().toList());
    }

    private int[] bestOrder(List<ScheduledPlace> places, int hotelIndex, GoogleRouteMatrixService.Matrix matrix) {
        int count = places.size();
        if (count == 1) return new int[] { 0 };
        int[] best = null;
        double bestCost = Double.POSITIVE_INFINITY;
        int startFrom = hotelIndex >= 0 ? hotelIndex : 0;
        int endAt = hotelIndex >= 0 ? hotelIndex + 1 : count;
        for (int seed = startFrom; seed < endAt; seed++) {
            int[] order = nearestNeighbor(count, seed, hotelIndex, matrix);
            if (order == null) continue;
            improveTwoOpt(order, hotelIndex, matrix);
            double cost = routeCost(order, hotelIndex, matrix);
            if (cost < bestCost) { best = order; bestCost = cost; }
        }
        return best;
    }

    private int[] nearestNeighbor(int count, int seed, int hotelIndex, GoogleRouteMatrixService.Matrix matrix) {
        int[] order = new int[count];
        boolean[] visited = new boolean[count];
        int current = hotelIndex >= 0 ? hotelIndex : seed;
        int position = 0;
        if (hotelIndex < 0) { order[position++] = seed; visited[seed] = true; }
        while (position < count) {
            int next = -1;
            double nextCost = Double.POSITIVE_INFINITY;
            for (int candidate = 0; candidate < count; candidate++) {
                if (!visited[candidate] && matrix.hasRoute(current, candidate) && matrix.minutes()[current][candidate] < nextCost) {
                    next = candidate; nextCost = matrix.minutes()[current][candidate];
                }
            }
            if (next < 0) return null;
            order[position++] = next; visited[next] = true; current = next;
        }
        return order;
    }

    private void improveTwoOpt(int[] order, int hotelIndex, GoogleRouteMatrixService.Matrix matrix) {
        boolean improved = true;
        while (improved) {
            improved = false;
            double currentCost = routeCost(order, hotelIndex, matrix);
            for (int left = 0; left < order.length - 1 && !improved; left++) {
                for (int right = left + 1; right < order.length; right++) {
                    reverse(order, left, right);
                    double candidateCost = routeCost(order, hotelIndex, matrix);
                    if (candidateCost + 0.001 < currentCost) { improved = true; break; }
                    reverse(order, left, right);
                }
            }
        }
    }

    private double routeCost(int[] order, int hotelIndex, GoogleRouteMatrixService.Matrix matrix) {
        double cost = 0;
        int previous = hotelIndex >= 0 ? hotelIndex : order[0];
        int fromPosition = hotelIndex >= 0 ? 0 : 1;
        for (int i = fromPosition; i < order.length; i++) {
            int next = order[i];
            if (!matrix.hasRoute(previous, next)) return Double.POSITIVE_INFINITY;
            cost += matrix.minutes()[previous][next];
            previous = next;
        }
        if (hotelIndex >= 0) {
            if (!matrix.hasRoute(previous, hotelIndex)) return Double.POSITIVE_INFINITY;
            cost += matrix.minutes()[previous][hotelIndex];
        }
        return cost;
    }

    private void reverse(int[] order, int left, int right) {
        while (left < right) { int value = order[left]; order[left++] = order[right]; order[right--] = value; }
    }

    private Integer returnDeadline(String notes) {
        if (notes == null || !(notes.contains("숙소") || notes.contains("호텔"))
                || !(notes.contains("돌아") || notes.contains("복귀") || notes.contains("귀가"))) return null;
        Matcher matcher = RETURN_TIME.matcher(notes);
        Integer deadline = null;
        while (matcher.find()) {
            int hour = Integer.parseInt(matcher.group(2));
            int minute = matcher.group(3) != null ? Integer.parseInt(matcher.group(3))
                    : matcher.group(4) != null && !matcher.group(4).isBlank() ? Integer.parseInt(matcher.group(4)) : 0;
            if ("오후".equals(matcher.group(1)) && hour < 12) hour += 12;
            if ("오전".equals(matcher.group(1)) && hour == 12) hour = 0;
            deadline = hour * 60 + minute;
        }
        return deadline;
    }

    private boolean isJapanDestination(String destination) {
        if (destination == null) return false;
        String value = destination.toLowerCase(java.util.Locale.ROOT);
        return value.contains("japan") || value.contains("\u65e5\u672c") || value.contains("\u6771\u4eac")
                || value.contains("\u5927\u962a") || value.contains("\u4eac\u90fd") || value.contains("\u798f\u5ca1")
                || value.contains("\u672d\u5e4c") || value.contains("tokyo") || value.contains("osaka")
                || value.contains("kyoto") || value.contains("fukuoka") || value.contains("sapporo");
    }

    private String formatTime(int totalMinutes) {
        int normalized = Math.max(0, totalMinutes) % (24 * 60);
        return String.format("%02d:%02d", normalized / 60, normalized % 60);
    }

    public record Itinerary(String summary, List<ScheduledPlace> places, boolean routeOptimized,
                            boolean constraintsMet, List<String> warnings) {}
}
