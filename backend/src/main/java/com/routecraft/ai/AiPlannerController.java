package com.routecraft.ai;

import com.routecraft.account.AuthController;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.util.List;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/ai")
public class AiPlannerController {
    private final AiPlannerService planner;
    private final AuthController auth;

    public AiPlannerController(AiPlannerService planner, AuthController auth) {
        this.planner = planner;
        this.auth = auth;
    }

    public record RecommendationRequest(@NotBlank @Size(max = 120) String destination,
                                        @NotNull LocalDate startDate, @Min(1) @Max(30) int days,
                                        @Min(1) @Max(100) int travelers, @NotBlank @Size(max = 30) String transport) {}
    public record ItineraryRequest(@NotBlank @Size(max = 120) String destination,
                                   @NotNull LocalDate startDate, @Min(1) @Max(30) int days,
                                   @Min(1) @Max(100) int travelers, @NotBlank @Size(max = 30) String transport,
                                   @Size(max = 200) String hotelAddress,
                                   @Size(max = 1000) String notes,
                                   boolean allowNewPlaces,
                                   @NotEmpty @Size(max = 30) List<@NotNull @Valid RequestedPlace> places) {}
    public record RequestedPlace(@NotBlank @Size(max = 150) String name, @Min(1) Integer preferredDay) {}
    public record PlaceSuggestionRequest(@NotBlank @Size(max = 120) String destination,
                                         @NotBlank @Size(max = 500) String request,
                                         @Size(max = 30) List<@NotBlank @Size(max = 150) String> selectedPlaces,
                                         @NotBlank @Size(max = 30) String transport) {}

    @PostMapping("/recommendations")
    public AiPlannerService.Recommendations recommendations(@Valid @RequestBody RecommendationRequest request,
                                                            HttpSession session) {
        auth.currentUser(session);
        return planner.recommend(request.destination(), request.startDate(), request.days(), request.travelers(), request.transport());
    }

    @PostMapping("/itinerary")
    public ItineraryRouteOptimizer.Itinerary itinerary(@Valid @RequestBody ItineraryRequest request, HttpSession session) {
        auth.currentUser(session);
        return planner.createItinerary(new AiPlannerService.ItineraryRequest(request.destination(), request.startDate(),
                request.days(), request.travelers(), request.transport(), request.hotelAddress(), request.allowNewPlaces(), request.places().stream()
                .map(place -> new AiPlannerService.RequestedPlace(place.name(), place.preferredDay())).toList(), request.notes()));
    }

    @PostMapping("/place-suggestions")
    public AiPlannerService.PlaceSuggestions placeSuggestions(@Valid @RequestBody PlaceSuggestionRequest request,
                                                              HttpSession session) {
        auth.currentUser(session);
        return planner.suggestPlaces(request.destination(), request.request(), request.selectedPlaces(), request.transport());
    }
}
