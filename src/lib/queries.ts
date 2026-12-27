import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AnalyticsDto,
  DayDto,
  FoodDto,
  MealDto,
  MeDto,
  ProfileDto,
  SavedMealDto,
  SyncTokenDto,
  UnitDto,
  WeightsDto,
} from "../../shared/api.js";
import { api, ApiFail } from "./api.js";

export const useMe = () =>
  useQuery({
    queryKey: ["me"],
    staleTime: Infinity,
    queryFn: () =>
      api.get<MeDto>("/me").catch((error: unknown) => {
        if (error instanceof ApiFail && error.status === 401) return null;
        throw error;
      }),
  });

export const useProfile = () => useQuery({ queryKey: ["profile"], queryFn: () => api.get<ProfileDto>("/profile") });
export const useDay = (date: string) =>
  useQuery({ queryKey: ["day", date], queryFn: () => api.get<DayDto>(`/day/${date}`) });
export const useMeal = (id: string | undefined) =>
  useQuery({ queryKey: ["meal", id], enabled: Boolean(id), queryFn: () => api.get<MealDto>(`/meals/${id}`) });
export const useRecent = () => useQuery({ queryKey: ["recent"], queryFn: () => api.get<MealDto[]>("/meals/recent") });
export const useSaved = () => useQuery({ queryKey: ["saved"], queryFn: () => api.get<SavedMealDto[]>("/saved-meals") });
export const useWeights = () => useQuery({ queryKey: ["weights"], queryFn: () => api.get<WeightsDto>("/weights") });
export const useAnalytics = (days: number) =>
  useQuery({
    queryKey: ["analytics", days],
    queryFn: () => api.get<AnalyticsDto>(`/analytics?days=${days}`),
    placeholderData: (previous) => previous,
  });
export const useFoods = (q: string) =>
  useQuery({
    queryKey: ["foods", q],
    queryFn: () => api.get<FoodDto[]>(`/foods?q=${encodeURIComponent(q)}`),
    placeholderData: (previous) => previous,
  });
export const useUnits = () => useQuery({ queryKey: ["units"], queryFn: () => api.get<UnitDto[]>("/units") });
export const useSyncToken = () => useQuery({ queryKey: ["sync"], queryFn: () => api.get<SyncTokenDto>("/sync-token") });

/** Anything that depends on logged data is fetched again. */
export function useRefresh() {
  const client = useQueryClient();
  return () =>
    Promise.all(
      ["day", "analytics", "weights", "profile", "recent", "meal"].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
}
