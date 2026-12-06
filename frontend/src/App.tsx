import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import GooglePlacePicker from "./GooglePlacePicker";
import GoogleRouteMap from "./GoogleRouteMap";
import HotelPickerModal from "./HotelPickerModal";

type User = { id: number; name: string; email: string };
type PlanPlace = { id?: number; name: string; dayNumber: number; orderIndex?: number; plannedTime?: string; notes?: string };
type PlaceIdea = { name: string; reason: string };
type RegionIdea = { name: string; reason?: string; lat?: number; lng?: number;places: PlaceIdea[] };
type ItineraryIdea = { summary: string; routeOptimized?: boolean; constraintsMet?: boolean; warnings?: string[]; places: Array<{ name: string; dayNumber: number; plannedTime: string; visitMinutes: number; travelMinutesBefore: number; reason: string }> };
type Plan = {
  id: number; title: string; destination: string; startDate: string; days: number; travelers: number;
  transport: string; hotelAddress?: string; notes?: string; createdAt: string; updatedAt?: string;places: PlanPlace[];
};
type PlanForm = Omit<Plan, "id" | "createdAt" | "places"> & {places: PlanPlace[] };

const emptyForm = (): PlanForm => ({
  title: "", destination: "", startDate: "", days: 2,
  travelers: 2, transport: "대중교통", hotelAddress: "", notes: "", places: [],
});

function renderAiText(text: string): ReactNode[] {
  const result: ReactNode[] = [];
  const linkPattern = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let cursor = 0;
  for (const match of text.matchAll(linkPattern)) {
    const index = match.index ?? 0;
    if (index > cursor) result.push(text.slice(cursor, index));
    result.push(<a key={`${index}-${match[2]}`} href={match[2]} target="_blank" rel="noreferrer" className="ai-source-link">{match[1]}</a>);
    cursor = index + match[0].length;
  }
  if (cursor < text.length) result.push(text.slice(cursor));
  return result;
}

function minutesFromTime(value?: string): number {
  const match = value?.match(/^(\d{1,2}):(\d{2})$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 9 * 60;
}

function timeFromMinutes(value: number): string {
  const normalized = Math.max(0, value);
  return `${String(Math.floor(normalized / 60) % 24).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
}

function dateForDay(startDate: string, dayNumber: number): string {
  const [year, month, day] = startDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + dayNumber - 1)).toISOString().slice(0, 10);
}

function visitMinutesFromNotes(notes?: string): number {
  const match = notes?.match(/(?:방문 약\s*(\d+)\s*분|(?:visit|방문 장소) about\s*(\d+)\s*min)/i);
  return Number(match?.[1] ?? match?.[2] ?? 60);
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...init.headers },
  });
  if (!response.ok) {
    const rawMessage = await response.text();
    let message = rawMessage;
    try {
      const problem = JSON.parse(rawMessage) as { message?: string; detail?: string };
      message = problem.message ?? problem.detail ?? rawMessage;
    } catch { /* Keep non-JSON API error text. */ }
    throw new Error(message || `요청에 실패했습니다 (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

function App() {
  const [screen, setScreen] = useState<"welcome" | "auth" | "home" | "mypage" | "form" | "plan">("welcome");
  const [authMode, setAuthMode] = useState<"login" | "register">("register");
  const [user, setUser] = useState<User | null>(null);
  const [profileEditing, setProfileEditing] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileEmail, setProfileEmail] = useState("");
  const [passwordEditing, setPasswordEditing] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [accountDeleting, setAccountDeleting] = useState(false);
  const [myPageFilter, setMyPageFilter] = useState<"all" | "upcoming" | "ongoing" | "completed">("all");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<Plan | null>(null);
  const [form, setForm] = useState<PlanForm>(emptyForm);
  const [planStep, setPlanStep] = useState(0);
  const [draftItinerary, setDraftItinerary] = useState<ItineraryIdea | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [nearbyRestaurantAnchor, setNearbyRestaurantAnchor] = useState("");
  const [nearbyRestaurantDay, setNearbyRestaurantDay] = useState(1);
  const [nearbyRestaurantIdeas, setNearbyRestaurantIdeas] = useState<PlaceIdea[]>([]);
  const [nearbyRestaurantSummary, setNearbyRestaurantSummary] = useState("");
  const [nearbyRestaurantError, setNearbyRestaurantError] = useState("");
  const [nearbyRestaurantBusy, setNearbyRestaurantBusy] = useState(false);
  const [nearbyRestaurantFromCache, setNearbyRestaurantFromCache] = useState(false);
  const nearbyRestaurantCache = useRef(new Map<string, { summary: string; places: PlaceIdea[]; savedAt: number }>());
  const recommendationCache = useRef(new Map<string, { summary: string; regions: RegionIdea[] }>());
  const [activePlanDay, setActivePlanDay] = useState(1);
  const [inlineRequest, setInlineRequest] = useState("");
  const [inlineSuggestions, setInlineSuggestions] = useState<PlaceIdea[]>([]);
  const [inlineSummary, setInlineSummary] = useState("");
  const [inlineBusy, setInlineBusy] = useState(false);
  const [inlineError, setInlineError] = useState("");
  const [insertAfterName, setInsertAfterName] = useState("");
  const [activeRegion, setActiveRegion] = useState("");
  const [aiRegions, setAiRegions] = useState<RegionIdea[]>([]);
  const [aiRecommendationSummary, setAiRecommendationSummary] = useState("");
  const [aiRecommendationError, setAiRecommendationError] = useState("");
  const [aiRecommendationsLoading, setAiRecommendationsLoading] = useState(false);
  const [aiItinerarySummary, setAiItinerarySummary] = useState("");
  const [reconfigureRequest, setReconfigureRequest] = useState("");
  const [allowNewReconfigurePlaces, setAllowNewReconfigurePlaces] = useState(false);
  const [hotelPickerOrigin, setHotelPickerOrigin] = useState<"form" | "plan" | null>(null);
  const [hotelSaveBusy, setHotelSaveBusy] = useState(false);
  const [hotelNotice, setHotelNotice] = useState("");
  const [pendingReconfiguration, setPendingReconfiguration] = useState<{ itinerary: ItineraryIdea; places: PlanPlace[]; notes: string } | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPlaceDay, setNewPlaceDay] = useState(1);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const loadPlans = async () => setPlans(await api<Plan[]>("/api/plans"));
  useEffect(() => {
    api<User>("/api/auth/me").then(async (currentUser) => {
      setUser(currentUser);
      await loadPlans();
      setScreen("home");
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!nearbyRestaurantAnchor) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNearbyRestaurantAnchor("");
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [nearbyRestaurantAnchor]);

  const startAuth = (mode: "login" | "register") => {
    setAuthMode(mode);
    setMessage("");
    setScreen("auth");
  };

  const submitAuth = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const currentUser = await api<User>(`/api/auth/${authMode === "register" ? "register" : "login"}`, {
        method: "POST", body: JSON.stringify(authMode === "register" ? { name, email, password } : { email, password }),
      });
      setUser(currentUser);
      await loadPlans();
      setScreen("home");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "계정 요청에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await api<void>("/api/auth/logout", { method: "POST" });
    setUser(null); setPlans([]); setScreen("welcome");
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;
    setBusy(true); setMessage("");
    try {
      const updated = await api<User>("/api/auth/me", {
        method: "PUT", body: JSON.stringify({ name: profileName, email: profileEmail }),
      });
      setUser(updated); setProfileEditing(false); setMessage("계정 정보를 저장했습니다.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "계정 정보를 저장하지 못했습니다.");
    } finally { setBusy(false); }
  };

  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (newPassword !== confirmPassword) { setMessage("새 비밀번호와 확인 값이 일치하지 않습니다."); return; }
    setBusy(true); setMessage("");
    try {
      await api<void>("/api/auth/me/password", {
        method: "PUT", body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); setPasswordEditing(false);
      setMessage("비밀번호를 변경했습니다.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "비밀번호를 변경하지 못했습니다.");
    } finally { setBusy(false); }
  };

  const deleteAccount = async (event: FormEvent) => {
    event.preventDefault();
    if (!window.confirm("회원탈퇴 시 계정과 저장된 모든 여행 플랜이 삭제되며 복구할 수 없습니다. 계속할까요?")) return;
    setBusy(true); setMessage("");
    try {
      await api<void>("/api/auth/me", { method: "DELETE", body: JSON.stringify({ currentPassword: deletePassword }) });
      setUser(null); setPlans([]); setSelectedPlan(null); setDeletePassword(""); setScreen("welcome");
      window.alert("회원탈퇴가 완료되었습니다.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "회원탈퇴를 처리하지 못했습니다.");
    } finally { setBusy(false); }
  };

  const beginNewPlan = () => {
    setForm(emptyForm()); setEditingId(null); setPlanStep(0); setDraftItinerary(null); setNearbyRestaurantAnchor(""); setNearbyRestaurantIdeas([]); setNearbyRestaurantSummary(""); setNearbyRestaurantError(""); setPendingReconfiguration(null); setReconfigureRequest(""); setActiveRegion(""); setAiRegions([]); setAiRecommendationSummary(""); setAiRecommendationError(""); setAiItinerarySummary(""); setInlineSuggestions([]); setInlineSummary(""); setInlineError(""); setMessage(""); setScreen("form");
  };

  const editPlan = (plan: Plan) => {
    setForm({ title: plan.title, destination: plan.destination, startDate: plan.startDate, days: plan.days,
      travelers: plan.travelers, transport: plan.transport, hotelAddress: plan.hotelAddress ?? "", notes: plan.notes ?? "", places: plan.places });
    setEditingId(plan.id); setPlanStep(0); setDraftItinerary(null); setNearbyRestaurantAnchor(""); setNearbyRestaurantIdeas([]); setNearbyRestaurantSummary(""); setNearbyRestaurantError(""); setPendingReconfiguration(null); setReconfigureRequest(""); setActiveRegion(""); setAiRecommendationError(""); setAiItinerarySummary(""); setInlineSuggestions([]); setInlineSummary(""); setInlineError(""); setMessage(""); setScreen("form");
  };

  const loadAiRecommendations = async (force = false) => {
    setPlanStep(1);
    const cacheKey = JSON.stringify([form.destination.trim(), form.startDate, form.days, form.travelers, form.transport]);
    const cached = recommendationCache.current.get(cacheKey);
    if (cached && !force) {
      setAiRegions(cached.regions); setAiRecommendationSummary(cached.summary); setAiRecommendationError("");
      if (!cached.regions.some((region) => region.name === activeRegion)) setActiveRegion(cached.regions[0]?.name ?? "");
      return;
    }
    setAiRecommendationsLoading(true); setAiRecommendationError(""); setAiRecommendationSummary(""); setAiRegions([]);
    try {
      const response = await api<{ summary: string; regions: RegionIdea[] }>("/api/ai/recommendations", {
        method: "POST", body: JSON.stringify({ destination: form.destination, startDate: form.startDate, days: form.days, travelers: form.travelers, transport: form.transport }),
      });
      recommendationCache.current.set(cacheKey, response);
      setAiRegions(response.regions); setAiRecommendationSummary(response.summary);
      if (response.regions[0]) setActiveRegion(response.regions[0].name);
    } catch (error) {
      setAiRecommendationError(error instanceof Error ? error.message : "Could not load AI place recommendations.");
    } finally { setAiRecommendationsLoading(false); }
  };

  const prepareDraftItinerary = async () => {
    if (!form.places.length) { setMessage("먼저 방문할 장소를 선택해 주세요."); return; }
    setDraftLoading(true); setMessage("");
    try {
      const draft = await api<ItineraryIdea>("/api/ai/itinerary", {
        method: "POST", body: JSON.stringify({
          destination: form.destination, startDate: form.startDate, days: form.days, travelers: form.travelers,
          transport: form.transport, hotelAddress: form.hotelAddress, notes: "", places: form.places.map(({ name: placeName, dayNumber }) => ({ name: placeName, preferredDay: dayNumber })),
        }),
      });
      setDraftItinerary(draft);
      setPlanStep(2);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "일차별 일정 초안을 만들지 못했습니다.");
    } finally { setDraftLoading(false); }
  };

  const requestNearbyRestaurants = async (anchor: string, forceRefresh = false) => {
    const day = newPlaceDay;
    const routePlaces = form.places.filter((place) => place.dayNumber === day).map((place) => place.name);
    const cacheKey = JSON.stringify([form.destination.trim(), activeRegion, anchor, form.transport]);
    const cached = nearbyRestaurantCache.current.get(cacheKey);
    setNearbyRestaurantAnchor(anchor); setNearbyRestaurantDay(day);
    setNearbyRestaurantError(""); setNearbyRestaurantIdeas([]); setNearbyRestaurantSummary("");
    if (!forceRefresh && cached && Date.now() - cached.savedAt < 30 * 60 * 1000) {
      setNearbyRestaurantIdeas(cached.places); setNearbyRestaurantSummary(cached.summary);
      setNearbyRestaurantFromCache(true); setNearbyRestaurantBusy(false);
      return;
    }
    setNearbyRestaurantFromCache(false); setNearbyRestaurantBusy(true);
    try {
      const result = await api<{ summary: string; places: PlaceIdea[] }>("/api/ai/place-suggestions", {
        method: "POST", body: JSON.stringify({ destination: `${form.destination}, ${activeRegion}`, request: `${anchor} \ubc14\ub85c \uadfc\ucc98 \ub3c4\ubcf4 \uc774\ub3d9 \uac00\ub2a5\ud55c \uc2e4\uc81c \ub9db\uc9d1\uc744 \ucd94\ucc9c\ud574\uc918. ${day}\uc77c\ucc28\uc5d0 \ubc29\ubb38\ud560 \uc7a5\uc18c\uc57c. \ub2e4\ub978 \uc9c0\uc5ed\uc758 \uc720\uba85 \ub9db\uc9d1\ubcf4\ub2e4 \uc774 \uc7a5\uc18c\uc5d0\uc11c \uac00\uae4c\uc6b4 \uacf3\uc744 \uc6b0\uc120\ud574\uc918.`, transport: form.transport, selectedPlaces: [anchor, ...routePlaces] }),
      });
      nearbyRestaurantCache.current.set(cacheKey, { ...result, savedAt: Date.now() });
      setNearbyRestaurantSummary(result.summary); setNearbyRestaurantIdeas(result.places);
      setNearbyRestaurantFromCache(false);
    } catch (error) { setNearbyRestaurantError(error instanceof Error ? error.message : "\uc8fc\ubcc0 \ub9db\uc9d1\uc744 \ubd88\ub7ec\uc624\uc9c0 \ubabb\ud588\uc2b5\ub2c8\ub2e4."); }
    finally { setNearbyRestaurantBusy(false); }
  };

  const addNearbyRestaurant = (idea: PlaceIdea) => {
    if (form.places.some((place) => place.name === idea.name)) return;
    updateForm("places", [...form.places, { name: idea.name, dayNumber: nearbyRestaurantDay, plannedTime: "12:00", notes: `${nearbyRestaurantAnchor} \uadfc\ucc98 \ub9db\uc9d1 \ucd94\ucc9c` }]);
  };

  const persistPlan = async (planForm: PlanForm) => {
    const saved = await api<Plan>(editingId ? `/api/plans/${editingId}` : "/api/plans", {
      method: editingId ? "PUT" : "POST",
      body: JSON.stringify({ ...planForm,places: planForm.places.map(({ name: placeName, dayNumber, plannedTime, notes }) => ({ name: placeName, dayNumber, plannedTime, notes })) }),
    });
    await loadPlans(); setSelectedPlan(saved); setInlineSuggestions([]); setInlineSummary(""); setInlineError(""); setScreen("plan");
  };

  const savePlan = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.places.length) { setMessage("AI 일정을 만들려면 먼저 방문 장소를 선택해 주세요."); return; }
    setBusy(true); setMessage("");
    try {
      const itinerary = await api<ItineraryIdea>("/api/ai/itinerary", {
        method: "POST", body: JSON.stringify({
          destination: form.destination, startDate: form.startDate, days: form.days, travelers: form.travelers,
          transport: form.transport, hotelAddress: form.hotelAddress, notes: form.notes,
         places: form.places.map(({ name: placeName, dayNumber }) => ({ name: placeName, preferredDay: dayNumber })),
        }),
      });
      if (itinerary.constraintsMet === false) {
        throw new Error(itinerary.warnings?.join(" ") || "요청한 일정 조건을 확인하지 못해 저장을 보류했습니다.");
      }
      const requestedNames = form.places.map((place) => place.name).sort();
      const scheduledNames = itinerary.places.map((place) => place.name).sort();
      if (requestedNames.length !== scheduledNames.length || requestedNames.some((placeName, index) => placeName !== scheduledNames[index])) {
        throw new Error("AI가 선택한 장소 전체를 일정에 반영하지 못했습니다. 다시 시도해 주세요.");
      }
      const plannedPlaces = itinerary.places.map((planned) => ({
        ...form.places.find((place) => place.name === planned.name),
        name: planned.name, dayNumber: planned.dayNumber, plannedTime: planned.plannedTime,
        notes: [`방문 약 ${planned.visitMinutes}분`, planned.reason, planned.travelMinutesBefore > 0 ? `이전 장소에서 이동 약 ${planned.travelMinutesBefore}분` : ""].filter(Boolean).join(" · "),
      }));
      const plannedForm = { ...form, places: plannedPlaces };
      setForm(plannedForm); setAiItinerarySummary(itinerary.summary);
      await persistPlan(plannedForm);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "플랜 저장에 실패했습니다.");
    } finally { setBusy(false); }
  };

  const previewFullReconfiguration = async () => {
    if (!selectedPlan) return;
    setBusy(true); setMessage(""); setPendingReconfiguration(null); setInlineError("");
    const revisedNotes = [selectedPlan.notes, reconfigureRequest].filter((value) => value?.trim()).join("\n");
    try {
      const itinerary = await api<ItineraryIdea>("/api/ai/itinerary", { method: "POST", body: JSON.stringify({
        destination: selectedPlan.destination, startDate: selectedPlan.startDate, days: selectedPlan.days,
        travelers: selectedPlan.travelers, transport: selectedPlan.transport, hotelAddress: selectedPlan.hotelAddress,
        notes: revisedNotes, allowNewPlaces: allowNewReconfigurePlaces,
        places: selectedPlan.places.map(({ name: placeName, dayNumber }) => ({ name: placeName, preferredDay: dayNumber })),
      }) });
      const requestedNames = selectedPlan.places.map((place) => place.name).sort();
      const scheduledNames = itinerary.places.map((place) => place.name).sort();
      const requestedCounts = new Map<string, number>();
      const scheduledCounts = new Map<string, number>();
      requestedNames.forEach((placeName) => requestedCounts.set(placeName, (requestedCounts.get(placeName) ?? 0) + 1));
      scheduledNames.forEach((placeName) => scheduledCounts.set(placeName, (scheduledCounts.get(placeName) ?? 0) + 1));
      const allExistingPlacesIncluded = [...requestedCounts].every(([placeName, count]) => (scheduledCounts.get(placeName) ?? 0) >= count);
      const duplicateAddedPlace = [...scheduledCounts].some(([placeName, count]) => count > Math.max(1, requestedCounts.get(placeName) ?? 0));
      const newPlaceCount = scheduledNames.length - requestedNames.length;
      const existingNames = new Set(requestedNames);
      const additionsByDay = new Map<number, number>();
      itinerary.places.filter((place) => !existingNames.has(place.name)).forEach((place) => {
        additionsByDay.set(place.dayNumber, (additionsByDay.get(place.dayNumber) ?? 0) + 1);
      });
      const tooManyNewPlacesInDay = [...additionsByDay.values()].some((count) => count > 3);
      if (!allExistingPlacesIncluded
        || (!allowNewReconfigurePlaces && newPlaceCount !== 0)
        || (allowNewReconfigurePlaces && (newPlaceCount < 0 || newPlaceCount > 3 * selectedPlan.days || duplicateAddedPlace || tooManyNewPlacesInDay))) {
        throw new Error("AI 일정에 기존 방문 장소가 모두 포함되지 않아 미리보기를 만들지 못했습니다.");
      }
      const nextPlaces = itinerary.places.map((place) => ({
        ...selectedPlan.places.find((existing) => existing.name === place.name),
        name: place.name, dayNumber: place.dayNumber, plannedTime: place.plannedTime,
        notes: [`방문 약 ${place.visitMinutes}분`, place.reason, place.travelMinutesBefore > 0 ? `이전 장소에서 이동 약 ${place.travelMinutesBefore}분` : ""].filter(Boolean).join(" · "),
      }));
      setPendingReconfiguration({ itinerary, places: nextPlaces, notes: revisedNotes });
    } catch (error) { setInlineError(error instanceof Error ? error.message : "전체 일정 재구성에 실패했습니다."); }
    finally { setBusy(false); }
  };

  const applyFullReconfiguration = async () => {
    if (!selectedPlan || !pendingReconfiguration) return;
    setBusy(true); setInlineError("");
    try {
      const saved = await api<Plan>(`/api/plans/${selectedPlan.id}`, { method: "PUT", body: JSON.stringify({
        title: selectedPlan.title, destination: selectedPlan.destination, startDate: selectedPlan.startDate,
        days: selectedPlan.days, travelers: selectedPlan.travelers, transport: selectedPlan.transport,
        hotelAddress: selectedPlan.hotelAddress, notes: pendingReconfiguration.notes,
        places: pendingReconfiguration.places.map(({ name: placeName, dayNumber, plannedTime, notes }) => ({ name: placeName, dayNumber, plannedTime, notes })),
      }) });
      setSelectedPlan(saved); setAiItinerarySummary(pendingReconfiguration.itinerary.summary);
      setPendingReconfiguration(null); setReconfigureRequest(""); setAllowNewReconfigurePlaces(false); await loadPlans();
    } catch (error) { setInlineError(error instanceof Error ? error.message : "재구성한 일정을 저장하지 못했습니다."); }
    finally { setBusy(false); }
  };

  const savePlanWithoutAi = async () => {
    setBusy(true); setMessage("");
    try { await persistPlan(form); }
    catch (error) { setMessage(error instanceof Error ? error.message : "플랜 저장에 실패했습니다."); }
    finally { setBusy(false); }
  };

  const openPlan = async (id: number) => {
    try { setSelectedPlan(await api<Plan>(`/api/plans/${id}`)); setActivePlanDay(1); setInsertAfterName(""); setAiItinerarySummary(""); setReconfigureRequest(""); setAllowNewReconfigurePlaces(false); setPendingReconfiguration(null); setInlineSuggestions([]); setInlineSummary(""); setInlineError(""); setScreen("plan"); }
    catch (error) { setMessage(error instanceof Error ? error.message : "플랜을 불러오지 못했습니다."); }
  };

  const savePlanPlaces = async (places: PlanPlace[], summary?: string, alreadyBusy = false) => {
    if (!selectedPlan || (busy && !alreadyBusy)) return;
    setBusy(true); setInlineError("");
    try {
      const ordered = [...places].sort((a, b) => a.dayNumber - b.dayNumber || (a.plannedTime ?? "").localeCompare(b.plannedTime ?? ""));
      const saved = await api<Plan>(`/api/plans/${selectedPlan.id}`, { method: "PUT", body: JSON.stringify({ ...selectedPlan,
        places: ordered.map(({ name, dayNumber, plannedTime, notes }) => ({ name, dayNumber, plannedTime, notes })) }) });
      setSelectedPlan(saved); if (summary) setAiItinerarySummary(summary); setInlineSuggestions([]); setInlineSummary("");
      await loadPlans();
    } catch (error) { setInlineError(error instanceof Error ? error.message : "일정을 저장하지 못했습니다."); }
    finally { setBusy(false); }
  };

  const addPlanPlace = async (name: string, reason: string, afterName = insertAfterName) => {
    if (!selectedPlan || busy || selectedPlan.places.some((place) => place.name === name)) return;
    setBusy(true); setInlineError("");
    try {
      const dayPlaces = selectedPlan.places.filter((place) => place.dayNumber === activePlanDay)
        .sort((a, b) => (a.plannedTime ?? "").localeCompare(b.plannedTime ?? ""));
      const anchorIndex = dayPlaces.findIndex((place) => place.name === afterName);
      const insertAtStart = afterName === "__START__";
      const insertIndex = insertAtStart ? 0 : anchorIndex >= 0 ? anchorIndex + 1 : dayPlaces.length;
      const itinerary = await api<ItineraryIdea>("/api/ai/itinerary", { method: "POST", body: JSON.stringify({
        destination: selectedPlan.destination, startDate: selectedPlan.startDate, days: selectedPlan.days,
        travelers: selectedPlan.travelers, transport: selectedPlan.transport, hotelAddress: selectedPlan.hotelAddress, notes: selectedPlan.notes,
        places: [...selectedPlan.places, { name, dayNumber: activePlanDay }].map((place) => ({ name: place.name, preferredDay: place.dayNumber })),
      }) });
      const generated = itinerary.places.find((place) => place.name === name);
      if (!generated) throw new Error("추천 장소의 일정을 만들지 못했습니다. 다시 시도해 주세요.");

      const anchor = anchorIndex >= 0 ? dayPlaces[anchorIndex] : undefined;
      const visitMinutes = generated.visitMinutes;
      const travelMinutes = generated.travelMinutesBefore;
      const delayMinutes = visitMinutes + travelMinutes;
      const insertTime = insertAtStart
        ? minutesFromTime(dayPlaces[0]?.plannedTime ?? "09:00")
        : anchor
          ? minutesFromTime(anchor.plannedTime) + visitMinutesFromNotes(anchor.notes) + travelMinutes
          : dayPlaces.length
            ? minutesFromTime(dayPlaces[dayPlaces.length - 1].plannedTime) + visitMinutesFromNotes(dayPlaces[dayPlaces.length - 1].notes) + travelMinutes
            : 9 * 60;
      const shiftedDay = dayPlaces.map((place, index) => ({
        ...place,
        plannedTime: (insertAtStart && index >= insertIndex) || (anchorIndex >= 0 && index > anchorIndex)
          ? timeFromMinutes(minutesFromTime(place.plannedTime) + delayMinutes) : place.plannedTime,
      }));
      const newPlace: PlanPlace = { name, dayNumber: activePlanDay, plannedTime: timeFromMinutes(insertTime),
        notes: `방문 약 ${visitMinutes}분 · ${reason}${travelMinutes ? ` · 이동 약 ${travelMinutes}분` : ""}` };
      const nextDay = [...shiftedDay.slice(0, insertIndex), newPlace, ...shiftedDay.slice(insertIndex)];
      const otherDays = selectedPlan.places.filter((place) => place.dayNumber !== activePlanDay);
      const positionSummary = insertAtStart ? "첫 번째" : anchor ? `${anchor.name} 다음` : "마지막";
      await savePlanPlaces([...otherDays, ...nextDay], `${name}을(를) ${positionSummary}에 넣었고, 기존 장소 순서는 유지했습니다.`, true);
    } catch (error) { setInlineError(error instanceof Error ? error.message : "장소를 일정에 추가하지 못했습니다."); setBusy(false); }
  };

  const removePlanPlace = (placeName: string) => {
    if (!selectedPlan) return;
    if (insertAfterName === placeName) setInsertAfterName("");
    void savePlanPlaces(selectedPlan.places.filter((place) => place.name !== placeName));
  };

  const requestPlanPlaceSuggestions = async (requestText = inlineRequest, dayNumber = activePlanDay) => {
    if (!selectedPlan || !requestText.trim()) return;
    setInlineBusy(true); setInlineError(""); setInlineSuggestions([]);
    setInlineRequest(requestText);
    try {
      setActivePlanDay(dayNumber);
      const route = selectedPlan.places.filter((place) => place.dayNumber === dayNumber)
        .sort((a, b) => (a.plannedTime ?? "").localeCompare(b.plannedTime ?? ""));
      const ordinal = requestText.match(/(\d+)\s*(?:\uBC88|\uBC88\uC9F8)/u);
      const anchor = ordinal ? route[Number(ordinal[1]) - 1] : undefined;
      const routeContext = route.map((place, index) => `${index + 1}. ${place.name}`).join(" -> ");
      const contextualRequest = `${requestText.trim()}\nDay ${dayNumber} route in visit order: ${routeContext || "no stops selected"}.${anchor ? ` Use ${anchor.name} as the exact geographic anchor.` : ""} Recommend only places in or immediately beside this day's route area; do not suggest distant places or another city.`;
      setInsertAfterName(anchor?.name ?? "");
      const result = await api<{ summary: string;places: PlaceIdea[] }>("/api/ai/place-suggestions", { method: "POST", body: JSON.stringify({
        destination: selectedPlan.destination, request: contextualRequest, transport: selectedPlan.transport,
        selectedPlaces: route.map((place) => place.name),
      }) });
      setInlineSummary(anchor ? `“${ordinal?.[1]}번 근처” 요청을 반영해 ${ordinal?.[1]}번 ${anchor.name} 다음을 추가 위치로 선택했어요. 아래에서 위치를 바꿀 수 있습니다. ${result.summary}` : result.summary);
      setInlineSuggestions(result.places);
    } catch (error) { setInlineError(error instanceof Error ? error.message : "장소 추천을 불러오지 못했습니다."); }
    finally { setInlineBusy(false); }
  };

  const deletePlan = async (plan: Plan) => {
    if (!window.confirm(`'${plan.title}' 플랜을 삭제할까요?`)) return;
    try { await api<void>(`/api/plans/${plan.id}`, { method: "DELETE" }); await loadPlans(); setScreen("mypage"); setMessage("플랜을 삭제했습니다."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "플랜 삭제에 실패했습니다."); }
  };

  const updateForm = <K extends keyof PlanForm>(key: K, value: PlanForm[K]) => setForm((current) => ({ ...current, [key]: value }));
  const savePlanHotel = async (address: string) => {
    if (!selectedPlan) return;
    setHotelSaveBusy(true);
    setHotelNotice("");
    try {
      const saved = await api<Plan>(`/api/plans/${selectedPlan.id}`, { method: "PUT", body: JSON.stringify({
        title: selectedPlan.title, destination: selectedPlan.destination, startDate: selectedPlan.startDate,
        days: selectedPlan.days, travelers: selectedPlan.travelers, transport: selectedPlan.transport,
        hotelAddress: address, notes: selectedPlan.notes,
        places: selectedPlan.places.map(({ name: placeName, dayNumber, plannedTime, notes }) => ({ name: placeName, dayNumber, plannedTime, notes })),
      }) });
      setSelectedPlan(saved);
      await loadPlans();
      setHotelPickerOrigin(null);
      setHotelNotice("숙소를 저장했어요. 지도 경로에 반영했습니다.");
    } catch (error) {
      setHotelNotice(error instanceof Error ? error.message : "숙소 저장에 실패했습니다.");
    } finally { setHotelSaveBusy(false); }
  };
  const selectHotel = (address: string) => {
    if (hotelPickerOrigin === "form") {
      updateForm("hotelAddress", address);
      setHotelPickerOrigin(null);
      return;
    }
    void savePlanHotel(address);
  };
  const toggleSuggestedPlace = (placeName: string) => {
    const exists = form.places.some((place) => place.name === placeName);
    updateForm("places", exists
      ? form.places.filter((place) => place.name !== placeName)
      : [...form.places, { name: placeName, dayNumber: newPlaceDay, plannedTime: "12:00" }]);
  };
  const regionChoices = aiRegions;
  const selectedRegion = regionChoices.find((region) => region.name === activeRegion) ?? regionChoices[0];
  const currentDate = new Date();
  const today = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, "0")}-${String(currentDate.getDate()).padStart(2, "0")}`;
  const planStatus = (plan: Plan) => {
    const lastDay = dateForDay(plan.startDate, plan.days);
    return lastDay < today ? "completed" : plan.startDate > today ? "upcoming" : "ongoing";
  };
  const visibleMyPagePlans = myPageFilter === "all" ? plans : plans.filter((plan) => planStatus(plan) === myPageFilter);

  return <div className="app-shell">
    <header className="topbar">
      <button className="brand-button" onClick={() => setScreen(user ? "home" : "welcome")}><span className="brand"><span className="brand-mark">R</span><span>Route<span>Craft</span></span></span></button>
      <nav className="nav-links">
        {user && <><button onClick={() => setScreen("home")}>내 여행</button><button onClick={() => setScreen("mypage")}>마이페이지</button></>}
      </nav>
      <div className="header-actions">{user ? <><span>{user.name}님</span><button className="help-button" onClick={logout}>로그아웃</button></> : <button className="help-button" onClick={() => startAuth("login")}>로그인</button>}</div>
    </header>

    {screen === "welcome" && <main className="welcome-main"><section className="welcome-hero"><div className="welcome-content">
      <span className="eyebrow">나의 여행을 한places에 정리해요</span>
      <h1 className="welcome-title">여행 준비부터 기록까지,<br /><strong>RouteCraft</strong>와 함께.</h1>
      <p>여행 일정과 방문 장소를 직접 정리하고<br />내 플랜으로 저장해 언제든 다시 확인하세요.</p>
      <div className="welcome-actions"><button className="primary-button" onClick={() => startAuth("register")}>회원가입</button><button className="secondary-button" onClick={() => startAuth("login")}>로그인</button></div>
      <div className="welcome-points"><span>여행 플랜 저장</span><span>방문 장소 관리</span><span>내 계정에서 확인</span></div>
    </div><div className="welcome-visual"><div className="preview-card preview-main"><small>ROUTECRAFT TRAVEL PLANNER</small><h3>여행 일정을 한눈에</h3><p>방문 장소와 날짜별 동선을 정리해요.</p><p>조건이 바뀌면 전체 일정을 다시 구성해요.</p><span className="preview-note">여행 플랜을 만들고 계정에 저장하세요.</span></div></div></section></main>}

    {screen === "auth" && <main className="setup-main auth-main"><div className="wizard-heading"><span className="eyebrow">RouteCraft 계정</span><h1 className="page-title">{authMode === "register" ? "회원가입" : "로그인"}</h1><p>저장한 여행 플랜을 내 계정에서 관리하세요.</p></div>
      <form className="form-card auth-card" onSubmit={submitAuth}>
        {authMode === "register" && <label className="field">이름<input className="control" value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" required maxLength={60} /></label>}
        <label className="field">이메일<input className="control" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required /></label>
        <label className="field">비밀번호<input className="control" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={authMode === "register" ? "new-password" : "current-password"} minLength={authMode === "register" ? 8 : 1} required /><small>비밀번호는 8자 이상으로 설정해 주세요.</small></label>
        {message && <p className="form-message">{message}</p>}
        <button className="primary-button full" disabled={busy}>{busy ? "처리 중…" : authMode === "register" ? "계정 만들기" : "로그인"}</button>
        <p className="auth-switch">{authMode === "register" ? "이미 계정이 있나요?" : "처음 방문하셨나요?"} <button type="button" onClick={() => startAuth(authMode === "register" ? "login" : "register")}>{authMode === "register" ? "로그인" : "회원가입"}</button></p>
      </form></main>}

    {screen === "home" && <main className="itinerary-main"><div className="itinerary-header"><div><span className="eyebrow">환영합니다, {user?.name}님</span><h1 className="page-title">나의 여행 플랜</h1><p>여행 정보를 기록하고 방문 장소를 관리하세요.</p></div><button className="primary-button" onClick={beginNewPlan}>＋ 새 플랜 만들기</button></div>
      {message && <p className="form-message">{message}</p>}
      <section className="plan-grid">{plans.length ? plans.map((plan) => <PlanCard key={plan.id} plan={plan} onOpen={() => void openPlan(plan.id)} />) : <div className="empty-card"><h2>아직 저장한 플랜이 없어요</h2><p>첫 여행의 날짜와 방문 장소를 기록해 보세요.</p><button className="primary-button" onClick={beginNewPlan}>여행 플랜 만들기</button></div>}</section>
    </main>}

    {screen === "mypage" && <main className="setup-main mypage-main"><div className="wizard-heading"><span className="eyebrow">계정 정보</span><h1 className="page-title">마이페이지</h1><p>내 계정 정보와 여행 플랜을 한곳에서 관리하세요.</p></div>
      {user && <section className="profile-card mypage-profile"><div className="profile-avatar">{user.name.slice(0, 1).toUpperCase()}</div>{profileEditing ? <form className="profile-edit-form" onSubmit={saveProfile}><label className="field">이름<input className="control" value={profileName} onChange={(event) => setProfileName(event.target.value)} maxLength={60} required /></label><label className="field">이메일<input className="control" type="email" value={profileEmail} onChange={(event) => setProfileEmail(event.target.value)} maxLength={190} required /></label><div className="profile-edit-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => { setProfileEditing(false); setMessage(""); }}>취소</button><button className="primary-button" disabled={busy}>{busy ? "저장 중…" : "변경사항 저장"}</button></div></form> : <><div className="profile-details"><h2>{user.name}</h2><p>{user.email}</p><button type="button" className="text-button" onClick={() => { setProfileName(user.name); setProfileEmail(user.email); setMessage(""); setProfileEditing(true); }}>계정 정보 수정</button></div><span className="profile-count">저장한 플랜 <strong>{plans.length}</strong></span></>}</section>}
      <section className="security-card"><div className="security-card-heading"><div><h2>비밀번호</h2><p>계정 보안을 위해 현재 비밀번호를 확인한 뒤 변경합니다.</p></div>{!passwordEditing && <button type="button" className="secondary-button" onClick={() => { setMessage(""); setPasswordEditing(true); }}>비밀번호 변경</button>}</div>{passwordEditing && <form className="password-change-form" onSubmit={changePassword}><label className="field">현재 비밀번호<input className="control" type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" required /></label><label className="field">새 비밀번호<input className="control" type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" minLength={8} maxLength={72} required /><small>8자 이상 입력해 주세요.</small></label><label className="field">새 비밀번호 확인<input className="control" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={8} maxLength={72} required /></label><div className="profile-edit-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => { setPasswordEditing(false); setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); setMessage(""); }}>취소</button><button className="primary-button" disabled={busy}>{busy ? "변경 중…" : "비밀번호 저장"}</button></div></form>}</section>
      <section className="mypage-stats" aria-label="여행 플랜 요약"><article><span>전체 플랜</span><strong>{plans.length}</strong></article><article><span>예정된 여행</span><strong>{plans.filter((plan) => planStatus(plan) === "upcoming").length}</strong></article><article><span>다녀온 여행</span><strong>{plans.filter((plan) => planStatus(plan) === "completed").length}</strong></article></section>
      <div className="mypage-heading"><div><h2>내 여행 플랜</h2><p>플랜을 선택하면 일정 상세와 수정 화면을 열 수 있어요.</p></div><button className="secondary-button" onClick={beginNewPlan}>＋ 새 플랜</button></div>
      {message && <p className="form-message">{message}</p>}
      <div className="mypage-filters" role="tablist" aria-label="여행 플랜 필터">{([ ["all", "전체"], ["upcoming", "예정"], ["ongoing", "여행 중"], ["completed", "완료"] ] as const).map(([key, label]) => <button type="button" role="tab" aria-selected={myPageFilter === key} className={myPageFilter === key ? "active" : ""} key={key} onClick={() => setMyPageFilter(key)}>{label}<span>{key === "all" ? plans.length : plans.filter((plan) => planStatus(plan) === key).length}</span></button>)}</div>
      <section className="plan-grid">{visibleMyPagePlans.length ? visibleMyPagePlans.map((plan) => <PlanCard key={plan.id} plan={plan} onOpen={() => void openPlan(plan.id)} />) : <div className="empty-card"><p>{plans.length ? "이 분류에 해당하는 여행 플랜이 없습니다." : "저장된 플랜이 없습니다."}</p><button className="primary-button" onClick={beginNewPlan}>{plans.length ? "새 여행 플랜 만들기" : "첫 플랜 만들기"}</button></div>}</section>
      <section className="account-danger-zone"><div><h2>회원탈퇴</h2><p>탈퇴하면 계정과 저장된 여행 플랜이 모두 삭제되며 복구할 수 없습니다.</p></div>{accountDeleting ? <form className="account-delete-form" onSubmit={deleteAccount}><label className="field">계속하려면 현재 비밀번호를 입력하세요<input className="control" type="password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} autoComplete="current-password" required /></label><div className="profile-edit-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => { setAccountDeleting(false); setDeletePassword(""); setMessage(""); }}>취소</button><button className="danger-confirm-button" disabled={busy}>{busy ? "탈퇴 처리 중…" : "계정 및 플랜 삭제"}</button></div></form> : <button type="button" className="danger-outline-button" onClick={() => { setMessage(""); setAccountDeleting(true); }}>회원탈퇴</button>}</section>
    </main>}

    {screen === "form" && <main className="setup-main wizard-main">
      <div className="wizard-heading"><button type="button" className="wizard-exit" onClick={() => setScreen("home")}>← 내 여행으로</button><span className="eyebrow">여행 플랜 만들기</span><h1 className="page-title">{["기본 여행 정보", "가고 싶은 곳", "추가 요청사항"][planStep]}</h1><p>{["여행의 기본 조건을 정해 주세요.", "방문할 장소를 고르고 날짜별로 정리하세요.", "먼저 구성한 날짜별 동선을 바탕으로 장소를 추천받고, 일정 조건을 정해 주세요."][planStep]}</p></div>
      <div className="wizard-progress" aria-label="플랜 작성 단계">{["기본 정보", "가고 싶은 곳", "추가 요청"].map((label, index) => <button type="button" key={label} className={planStep === index ? "active" : planStep > index ? "complete" : ""} onClick={() => index === 0 ? setPlanStep(0) : index === 1 ? void loadAiRecommendations() : planStep === 2 ? undefined : void prepareDraftItinerary()}><span>{index + 1}</span>{label}</button>)}</div>
      <form className="wizard-card plan-wizard" onSubmit={(event) => { if (planStep === 0) { event.preventDefault(); void loadAiRecommendations(); } else if (planStep === 1) { event.preventDefault(); void prepareDraftItinerary(); } else { void savePlan(event); } }}>
        <div className={`wizard-track wizard-step-${planStep}`}>
          <section className="wizard-slide"><div className="section-heading compact"><span className="section-icon">01</span><div><div role="heading" aria-level={2}>기본 여행 정보</div><p>여행지, 날짜와 이동 방식을 입력해 주세요.</p></div></div>
            <div className="form-grid wizard-form"><label className="field">플랜 이름<input className="control" value={form.title} onChange={(event) => updateForm("title", event.target.value)} placeholder="예: 도쿄 봄 여행" required maxLength={100} /></label><label className="field">여행지<input className="control" value={form.destination} onChange={(event) => updateForm("destination", event.target.value)} placeholder="예: 도쿄, 일본" required maxLength={120} /></label><label className="field">출발일<input className="control" type="date" value={form.startDate} onChange={(event) => updateForm("startDate", event.target.value)} required /></label><label className="field">여행 기간(일)<input className="control" type="number" min={1} max={30} value={form.days} onChange={(event) => { const days = Math.max(1, Math.min(30, Number(event.target.value) || 1)); setForm((current) => ({ ...current, days,places: current.places.map((place) => ({ ...place, dayNumber: Math.min(place.dayNumber, days) })) })); setNewPlaceDay((current) => Math.min(current, days)); }} required /></label><label className="field">여행 인원<input className="control" type="number" min={1} max={100} value={form.travelers} onChange={(event) => updateForm("travelers", Number(event.target.value))} required /></label><label className="field">이동 수단<select className="control" value={form.transport} onChange={(event) => updateForm("transport", event.target.value)}><option>대중교통</option><option>도보</option><option>자가용</option><option>택시</option></select></label></div>
          </section>
          <section className="wizard-slide"><div className="section-heading compact"><span className="section-icon">02</span><div><div role="heading" aria-level={2}>가고 싶은 곳</div><p>지역을 고르면 장소를 추가할 수 있어요. 추천이 부족하면 저장 후 일정 화면의 ‘전체 재구성’에서 새 장소를 더 요청할 수 있습니다.</p></div></div>
            {aiRecommendationsLoading && <div className="ai-recommendation-state" role="status"><span className="ai-loading-spinner"/><strong>AI가 여행지의 최신 정보를 확인하고 있어요</strong><p>지역별 인기 장소를 찾아 이 화면에 표시합니다.</p></div>}
            {!aiRecommendationsLoading && aiRecommendationError && <div className="ai-recommendation-state error"><strong>추천 장소를 불러오지 못했어요</strong><p>{aiRecommendationError}</p><button type="button" className="secondary-button" onClick={() => void loadAiRecommendations()}>다시 검색</button></div>}
            {!aiRecommendationsLoading && !aiRecommendationError && selectedRegion && <div className="region-picker"><GooglePlacePicker destination={form.destination} regions={regionChoices} selectedRegion={selectedRegion} selectedPlaces={form.places.map((place) => place.name)} onRegionChange={setActiveRegion} onAddPlace={(placeName) => { if (!form.places.some((place) => place.name === placeName)) updateForm("places", [...form.places, { name: placeName, dayNumber: newPlaceDay, plannedTime: "12:00" }]); }} />
              <aside className="region-sidebar"><div className="region-sidebar-title"><span>선택한 지역</span><strong>{selectedRegion.name}</strong></div><p>{renderAiText(aiRecommendationSummary || selectedRegion.reason || "AI가 검색한 지역별 추천 장소입니다.")}</p><div className="suggested-places">{selectedRegion.places.map(({ name: placeName, reason }) => {
                const selected = form.places.some((place) => place.name === placeName);
                const showingRestaurants = nearbyRestaurantAnchor === placeName;
                return <article className="suggested-place-card" key={placeName}>
                  <div className="suggested-place-main-row"><button type="button" className={`suggested-place-main ${selected ? "selected" : ""}`} onClick={() => toggleSuggestedPlace(placeName)}><span>{selected ? "\u2713" : "+"}</span><span>{placeName}{reason && <small>{renderAiText(reason)}</small>}</span></button><button type="button" className="suggested-nearby-button" disabled={nearbyRestaurantBusy} aria-expanded={showingRestaurants} onClick={() => void requestNearbyRestaurants(placeName)}>{nearbyRestaurantBusy && showingRestaurants ? "\ub9db\uc9d1 \ucc3e\ub294 \uc911\u2026" : "\ud83c\udf7d\ufe0f \uadfc\ucc98 \ub9db\uc9d1"}</button></div>
                </article>;
              })}</div><label className="field region-day-select">방문 날짜<select className="control" value={newPlaceDay} onChange={(event) => setNewPlaceDay(Number(event.target.value))}>{Array.from({ length: form.days }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}일차</option>)}</select></label></aside></div>}
            {!aiRecommendationsLoading && !aiRecommendationError && !selectedRegion && <div className="ai-recommendation-state"><strong>추천 장소가 아직 없어요</strong><p>기본 정보로 돌아가 AI 추천 장소를 불러오거나 여행지를 확인해 주세요.</p><button type="button" className="secondary-button" onClick={() => void loadAiRecommendations()}>AI 추천 장소 불러오기</button></div>}
            <section className="hotel-step-card"><div><strong>숙소를 정해 두셨나요?</strong><p>숙소를 선택하면 일정과 숙소 사이의 이동을 고려할 수 있어요. 지금 건너뛰어도 최종 일정에서 추가할 수 있습니다.</p>{form.hotelAddress && <small>선택한 숙소: {form.hotelAddress}</small>}</div><button type="button" className="secondary-button" onClick={() => setHotelPickerOrigin("form")}>{form.hotelAddress ? "숙소 변경" : "숙소 선택하기"}</button></section>
            <div className="place-editor-heading selected-place-heading"><div><h2>내가 고른 장소</h2><p>장소를 누르면 목록에서 빼거나 다시 추가할 수 있어요.</p></div><span>{form.places.length}곳</span></div><div className="chosen-places">{form.places.length ? form.places.map((place, index) => <button type="button" key={`${place.name}-${index}`} onClick={() => updateForm("places", form.places.filter((_, i) => i !== index))}><span>{place.dayNumber}일차</span>{place.name}<b>×</b></button>) : <p className="muted-copy">지도에서 지역을 고르고 방문 장소를 추가해 주세요.</p>}</div>
          </section>
            <section className="wizard-slide wizard-request-slide">
              <div className="section-heading compact"><span className="section-icon soft">03</span><div><div role="heading" aria-level={2}>추가 요청사항</div><p>장소 추천과 일정 조건을 나누어 입력할 수 있어요.</p></div></div>
              <section className="draft-preview-box">
                <div className="wizard-box-heading"><div><h2>{"AI\uac00 \uc815\ub9ac\ud55c \ub0a0\uc9dc\ubcc4 \ub3d9\uc120 \ucd08\uc548"}</h2><p>{"STEP 2\uc5d0\uc11c \uc120\ud0dd\ud55c \uc7a5\uc18c\ub97c \ubc14\ud0d5\uc73c\ub85c \ubc29\ubb38 \uc21c\uc11c\ub97c \uc815\ub9ac\ud588\uc5b4\uc694."}</p></div></div>
                <div className="draft-preview-days">{Array.from({ length: form.days }, (_, index) => index + 1).map((day) => <div key={day}><strong>{`${day}\uc77c\ucc28`}</strong><span>{draftItinerary?.places.filter((place) => place.dayNumber === day).sort((a, b) => a.plannedTime.localeCompare(b.plannedTime)).map((place) => `${place.plannedTime} ${place.name}`).join(" \u2192 ") || "\ubc30\uc815\ub41c \uc7a5\uc18c\uac00 \uc5c6\uc2b5\ub2c8\ub2e4."}</span></div>)}</div>
                {draftItinerary?.warnings?.map((warning) => <p className="route-constraint-warning" key={warning}>{warning}</p>)}
              </section>
              <section className="wizard-final-conditions">
                <div className="wizard-box-heading"><div><h2>AI 일정 생성 시 반영할 조건</h2><p>아래 조건은 맨 아래 일정 생성 시 함께 반영됩니다.</p></div></div>
                {!form.hotelAddress?.trim() && <p className="hotel-condition-note">숙소를 선택하지 않아 숙소 복귀 조건은 아직 적용되지 않습니다. 최종 일정에서 숙소를 추가한 뒤 복귀 조건을 설정할 수 있어요.</p>}
                <div className="request-examples"><span>빠른 요청</span><div><button type="button" onClick={() => updateForm("notes", "매일 오후 6시까지 숙소로 돌아오기")}>오후 6시 숙소 복귀</button><button type="button" onClick={() => updateForm("notes", "걷는 시간을 줄이고 대중교통을 이용하기")}>걷기 시간 줄이기</button><button type="button" onClick={() => updateForm("notes", "여유로운 일정으로 구성하기")}>여유로운 일정</button></div></div>
                <label className="field request-field">추가 요청사항<textarea className="control" rows={3} value={form.notes ?? ""} onChange={(event) => updateForm("notes", event.target.value)} maxLength={500} placeholder="예: 매일 오후 6시 전에 숙소로 돌아오고, 걷는 시간을 줄여 줘"/></label>
              </section>
              {draftLoading && <p className="draft-refresh-status" role="status">AI가 추천 장소를 포함해 날짜별 동선을 다시 정리하고 있어요.</p>}
              <div className="request-summary"><span>여행 기간 <strong>{form.days}</strong></span><span>방문 장소 <strong>{form.places.length}</strong></span><span>이동 수단 <strong>{form.transport}</strong></span><span>여행 인원 <strong>{form.travelers}</strong></span></div>
            </section>
        </div>
        {message && <p className="form-message wizard-message">{message}</p>}
        <div className="wizard-footer"><button type="button" className="secondary-button" onClick={() => planStep === 0 ? setScreen("home") : setPlanStep(planStep - 1)}>{planStep === 0 ? "취소" : "이전"}</button><span>STEP {planStep + 1} / 3</span>{planStep < 2 ? <button type="button" className="primary-button" disabled={planStep === 0 ? aiRecommendationsLoading : draftLoading || !form.places.length} onClick={() => planStep === 0 ? void loadAiRecommendations() : void prepareDraftItinerary()}>{draftLoading && planStep === 1 && <span className="ai-loading-spinner wizard-button-spinner"/>}{planStep === 0 ? aiRecommendationsLoading ? "추천 장소 찾는 중…" : "장소 선택으로 →" : draftLoading ? "AI가 일차별 순서 구성 중…" : "다음 →"}</button> : <div className="plan-save-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => void savePlanWithoutAi()}>그대로 저장</button><button type="submit" className="primary-button" disabled={busy || draftLoading || !form.places.length}>{busy ? "AI가 일정 생성 중…" : draftLoading ? "일차별 동선 갱신 중…" : "AI 일정 생성 및 저장"}</button></div>}</div>
      </form>
    </main>}
    {screen === "form" && nearbyRestaurantAnchor && <div className="restaurant-modal-backdrop" onClick={() => setNearbyRestaurantAnchor("")}>
      <section className="restaurant-modal" role="dialog" aria-modal="true" aria-labelledby="restaurant-modal-title" onClick={(event) => event.stopPropagation()}>
        <header className="restaurant-modal-header"><div><span className="eyebrow">{activeRegion} · {nearbyRestaurantDay}일차</span><h2 id="restaurant-modal-title">{nearbyRestaurantAnchor} 근처 맛집</h2><p>추천을 일정에 추가하면 해당 일차 동선에 반영됩니다.</p></div><button type="button" className="restaurant-modal-close" aria-label="닫기" onClick={() => setNearbyRestaurantAnchor("")}>×</button></header>
        <div className="restaurant-modal-tools">{nearbyRestaurantFromCache && <span>이전에 불러온 추천</span>}<button type="button" className="secondary-button" disabled={nearbyRestaurantBusy} onClick={() => void requestNearbyRestaurants(nearbyRestaurantAnchor, true)}>{nearbyRestaurantBusy ? "새 추천 찾는 중…" : "새로 추천받기"}</button></div>
        <div className="restaurant-modal-body" aria-live="polite">
          {nearbyRestaurantBusy && <div className="restaurant-modal-status"><span className="ai-loading-spinner"/><p>장소 주변의 맛집을 찾고 있어요…</p></div>}
          {nearbyRestaurantError && <p className="form-message">{nearbyRestaurantError}</p>}
          {nearbyRestaurantSummary && <p className="nearby-restaurant-summary">{renderAiText(nearbyRestaurantSummary)}</p>}
          {nearbyRestaurantIdeas.length > 0 && <div className="restaurant-modal-list">{nearbyRestaurantIdeas.map((idea) => { const added = form.places.some((place) => place.name === idea.name); return <article className="restaurant-modal-item" key={idea.name}><div><strong>{idea.name}</strong><p>{renderAiText(idea.reason)}</p></div><button type="button" className={added ? "secondary-button added" : "primary-button"} disabled={added} onClick={() => addNearbyRestaurant(idea)}>{added ? "추가됨" : `${nearbyRestaurantDay}일차에 추가`}</button></article>; })}</div>}
          {!nearbyRestaurantBusy && !nearbyRestaurantError && nearbyRestaurantIdeas.length === 0 && <p className="restaurant-modal-empty">추천 결과가 없어요. 새로 추천받기를 눌러 다시 찾아보세요.</p>}
        </div>
      </section>
    </div>}
    {screen === "plan" && selectedPlan && <main className="itinerary-main"><div className="itinerary-header"><div><button className="back-link" onClick={() => setScreen("home")}>← 내 여행으로</button><h1 className="page-title">{selectedPlan.title}</h1><p>{selectedPlan.destination} · {selectedPlan.days}일 · {selectedPlan.travelers}명 · {selectedPlan.transport}</p>{selectedPlan.hotelAddress && <p className="plan-hotel-address">숙소 · {selectedPlan.hotelAddress}</p>}</div><div className="plan-actions"><button className="secondary-button" onClick={() => setHotelPickerOrigin("plan")}>{selectedPlan.hotelAddress ? "숙소 변경" : "숙소 추가"}</button><button className="secondary-button" onClick={() => editPlan(selectedPlan)}>수정</button><button className="delete-button" onClick={() => void deletePlan(selectedPlan)}>삭제</button></div></div>
      {hotelNotice && <p className="hotel-update-notice" role="status">{hotelNotice}</p>}
      <div className="plan-date-line">▢ {selectedPlan.startDate} 출발 <span>· {selectedPlan.days}박 {selectedPlan.days + 1}일 · {selectedPlan.travelers}명</span></div>
      <div className="plan-day-place-groups">{Array.from({ length: selectedPlan.days }, (_, i) => i + 1).map((day) => <div className="plan-day-place-row" key={day}><strong>{day}일차</strong><div className="plan-place-chips">{selectedPlan.places.filter((place) => place.dayNumber === day).sort((a,b) => (a.plannedTime ?? "").localeCompare(b.plannedTime ?? "")).map((place) => <button type="button" className="plan-place-chip" key={place.id ?? place.name} onClick={() => { setActivePlanDay(day); setInsertAfterName(place.name); }}>{place.name}</button>)}</div><button type="button" className="day-food-recommend-button" disabled={inlineBusy} onClick={() => void requestPlanPlaceSuggestions(`${day}일차 동선 근처 맛집 추천해줘`, day)}>＋ 이 날의 맛집 AI 추천</button></div>)}</div>
      <nav className="plan-day-tabs">{Array.from({ length: selectedPlan.days }, (_, i) => i + 1).map((day) => <button type="button" key={day} className={day === activePlanDay ? "active" : ""} onClick={() => { if (day !== activePlanDay) setInsertAfterName(""); setActivePlanDay(day); }}><strong>{day}일차</strong><small>{new Date(new Date(`${selectedPlan.startDate}T00:00:00`).getTime() + (day - 1) * 86400000).toLocaleDateString("ko-KR", { month: "long", day: "numeric" })}</small></button>)}</nav>
      <div className="plan-detail-grid"><section className="schedule-panel plan-detail"><div className="panel-heading"><div><h2>{activePlanDay}일차 일정</h2><p>{selectedPlan.destination}의 동선을 고려한 하루</p></div><span>{selectedPlan.places.filter((place) => place.dayNumber === activePlanDay).length}곳</span></div>
        {selectedPlan.notes && <p className="plan-notes">{selectedPlan.notes}</p>}{aiItinerarySummary && <p className="ai-itinerary-summary"><strong>AI 일정 안내</strong>{renderAiText(aiItinerarySummary)}<small>AI가 제안한 방문 시각은 일정 초안입니다. 지도 아래 구간별 이동 거리와 시간은 Google Routes 기준입니다.</small></p>}
        <div className="detail-timeline">{selectedPlan.places.filter((place) => place.dayNumber === activePlanDay).sort((a,b) => (a.plannedTime ?? "").localeCompare(b.plannedTime ?? "")).map((place, index) => <article className="detail-timeline-row" key={place.id ?? `${place.name}-${index}`}><time>{place.plannedTime || "시간 미정"}</time><span className="detail-timeline-marker">{index + 1}</span><div><strong>{place.name}</strong><p>{place.notes || "방문 장소"}</p></div><button type="button" aria-label={`${place.name} 삭제`} onClick={() => removePlanPlace(place.name)}>×</button></article>)}{!selectedPlan.places.some((place) => place.dayNumber === activePlanDay) && <p className="muted-copy">이 날짜에 장소가 없습니다. 아래에서 AI 추천이나 직접 추가를 이용하세요.</p>}</div>
      </section><aside className="plan-detail-aside"><section className="map-card"><div className="map-heading"><strong>오늘의 이동 경로</strong><span>{activePlanDay}일차</span></div><GoogleRouteMap destination={selectedPlan.destination} startDate={dateForDay(selectedPlan.startDate, activePlanDay)} transport={selectedPlan.transport} hotelAddress={selectedPlan.hotelAddress} places={selectedPlan.places.filter((place) => place.dayNumber === activePlanDay).sort((a, b) => (a.plannedTime ?? "").localeCompare(b.plannedTime ?? ""))} /><div className="route-map-caption">H는 숙소입니다. { /japan|\uC77C\uBCF8|\u65E5\u672C|tokyo|\uB3C4\uCFE0|osaka|\uC624\uC0AC\uCE74|kyoto|\uAD50\uD1A0|fukuoka|sapporo/i.test(selectedPlan.destination) ? "일본 대중교통의 상세 경로와 환승은 구간별 Google Maps 링크에서 확인할 수 있어요." : "자동차·택시의 국내 구간은 지도 아래 추정 안내를 확인해 주세요. 그 밖의 경로 시간은 Google Routes 기준입니다."}</div></section>
</aside></div>
        <section className="modify-card"><div className="modify-heading"><div><h2>일정을 바꾸고 싶나요?</h2><p>{"\uD2B9\uC815 \uC77C\uCC28\uC758 \uB3D9\uC120\uC5D0 \uB9DE\uB294 \uC7A5\uC18C\uB97C \uCD94\uCC9C\uBC1B\uACE0, \uC6D0\uD558\uB294 \uD56D\uBAA9\uB9CC \uC77C\uC815\uC5D0 \uCD94\uAC00\uD560 \uC218 \uC788\uC5B4\uC694."}</p></div></div>
          <section className="full-reconfigure-card"><div><h3>AI로 전체 일정 재구성</h3><p>기존 장소를 유지하면서 Google Routes 이동시간과 새 조건을 반영합니다.</p></div>
            <textarea value={reconfigureRequest} onChange={(event) => { setReconfigureRequest(event.target.value); setPendingReconfiguration(null); }} placeholder="예: 매일 오후 6시까지 숙소에 돌아오고, 걷는 시간을 줄여줘" maxLength={1000}/>
            <label className="reconfigure-new-places-toggle"><input type="checkbox" checked={allowNewReconfigurePlaces} onChange={(event) => { setAllowNewReconfigurePlaces(event.target.checked); setPendingReconfiguration(null); }}/><span><strong>새로운 장소 추천 허용</strong><small>체크하면 요청에 맞는 장소를 하루 최대 3곳까지 일정에 추가할 수 있어요.</small></span></label>
            <button type="button" className="primary-button" disabled={busy || !selectedPlan.places.length} onClick={() => void previewFullReconfiguration()}>{busy && !pendingReconfiguration ? "AI와 Google Routes로 다시 계산 중…" : "전체 재구성 미리보기"}</button>
            {pendingReconfiguration && <div className="reconfigure-preview"><strong>{/japan|\uC77C\uBCF8|\u65E5\u672C|tokyo|\uB3C4\uCFE0|osaka|\uC624\uC0AC\uCE74|kyoto|\uAD50\uD1A0|fukuoka|sapporo/i.test(selectedPlan.destination) ? "일본 일정은 Google Maps 상세 경로 링크를 제공합니다" : pendingReconfiguration.itinerary.routeOptimized ? "Google Routes 이동시간 반영 완료" : "경로 최적화를 확인하지 못했어요"}</strong><p>{pendingReconfiguration.itinerary.summary}</p>
              {pendingReconfiguration.itinerary.warnings?.map((warning) => <p className="route-constraint-warning" key={warning}>{warning}</p>)}
              <div className="reconfigure-preview-days">{Array.from({ length: selectedPlan.days }, (_, dayIndex) => dayIndex + 1).map((day) => <div key={day}><b>{day}일차</b><span>{pendingReconfiguration.places.filter((place) => place.dayNumber === day).sort((a, b) => (a.plannedTime ?? "").localeCompare(b.plannedTime ?? "")).map((place) => `${place.plannedTime} ${place.name}`).join(" → ") || "장소 없음"}</span></div>)}</div>
              <div className="reconfigure-preview-actions"><button type="button" className="secondary-button" onClick={() => setPendingReconfiguration(null)}>취소</button><button type="button" className="primary-button" disabled={busy || pendingReconfiguration.itinerary.constraintsMet === false} onClick={() => void applyFullReconfiguration()}>이 일정으로 저장</button></div>
            </div>}
          </section>
          <section className="inline-request-section">
            <div className="inline-request-heading"><h3>{"\uD2B9\uC815 \uC77C\uCC28\uC5D0 \uC7A5\uC18C \uCD94\uCC9C\uBC1B\uAE30"}</h3><p>{"\uC120\uD0DD\uD55C \uB0A0\uC9DC\uC640 \uBC29\uBB38 \uC21C\uC11C, \uC785\uB825\uD55C \uC7A5\uC18C \uC8FC\uBCC0\uC744 \uAE30\uC900\uC73C\uB85C \uCD94\uCC9C\uD569\uB2C8\uB2E4."}</p></div>
          <label className="insert-position-control">추천 장소를 넣을 위치<select className="control" value={insertAfterName} onChange={(event) => setInsertAfterName(event.target.value)}><option value="">{activePlanDay}일차 마지막에 추가</option><option value="__START__">{activePlanDay}일차 시작에 추가</option>{selectedPlan.places.filter((place) => place.dayNumber === activePlanDay).sort((a,b) => (a.plannedTime ?? "").localeCompare(b.plannedTime ?? "")).map((place, index) => <option key={place.name} value={place.name}>{index + 1}번 {place.name} 다음</option>)}</select></label>
          <textarea value={inlineRequest} onChange={(event) => setInlineRequest(event.target.value)} placeholder="예: 2번 근처에 맛집 추천해줘"/>
          <button type="button" className="primary-button inline-suggestion-submit" disabled={inlineBusy || !inlineRequest.trim()} onClick={() => void requestPlanPlaceSuggestions()}>{inlineBusy ? "추천 찾는 중…" : "AI에게 물어보기"}</button>
          {inlineError && <p className="form-message">{inlineError}</p>}{inlineSummary && <p className="inline-ai-summary">{inlineSummary}</p>}{inlineSuggestions.map((place) => <article className="inline-suggestion-card" key={place.name}><div><strong>{place.name}</strong><p>{place.reason}</p><small>{insertAfterName === "__START__" ? `${activePlanDay}일차 시작` : insertAfterName ? `${insertAfterName} 다음` : `${activePlanDay}일차 마지막`}에 추가</small></div><button type="button" className="secondary-button" disabled={busy} onClick={() => void addPlanPlace(place.name, place.reason, insertAfterName)}>＋ 일정에 추가</button></article>)}
          </section>
        </section>
    </main>}
    {hotelPickerOrigin && <HotelPickerModal destination={hotelPickerOrigin === "plan" ? selectedPlan?.destination ?? form.destination : form.destination} isSaving={hotelSaveBusy} onClose={() => setHotelPickerOrigin(null)} onSelect={selectHotel} />}
  </div>;
}

function PlanCard({ plan, onOpen }: { plan: Plan; onOpen: () => void }) {
  return <button className="plan-card" onClick={onOpen}><span className="plan-card-icon">↗</span><span className="plan-card-body"><strong>{plan.title}</strong><span>{plan.destination} · {plan.days}일 · {plan.travelers}명</span><small>{plan.startDate} 출발 · 장소 {plan.places.length} places</small></span><span className="plan-card-arrow">→</span></button>;
}

export default App;
