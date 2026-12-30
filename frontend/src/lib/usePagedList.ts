import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { api, qs } from "@/lib/api";
import { LIST_PAGE_SIZE } from "@/lib/policy";

/** A list the server gives a page at a time. A short page is the last one. */
export const usePagedList = <T>(queryKey: readonly unknown[], endpoint: string, params: Record<string, string | undefined> = {}, enabled = true) =>
  useInfiniteQuery({
    queryKey: [...queryKey, params],
    queryFn: ({ pageParam }) => api.get<T[]>(`${endpoint}${qs({ ...params, page: pageParam })}`),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.length === LIST_PAGE_SIZE ? pages.length + 1 : undefined),
    placeholderData: keepPreviousData,
    enabled,
  });
