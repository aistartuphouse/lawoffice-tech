/** Reads one of a fixed set of values; null means the value isn't allowed. */
export function choiceParam<T extends string>(
  params: URLSearchParams,
  name: string,
  allowed: readonly T[]
): T | undefined | null {
  const raw = params.get(name)?.trim();
  if (!raw) return undefined;
  return allowed.find((value) => value === raw) ?? null;
}

export function pageParams(params: URLSearchParams) {
  const number = (name: string, fallback: number) => {
    const value = Number.parseInt(params.get(name) ?? "", 10);
    return Number.isFinite(value) ? value : fallback;
  };
  return {
    search: params.get("search")?.trim().slice(0, 200) || undefined,
    page: number("page", 1),
    pageSize: number("pageSize", 8),
  };
}
