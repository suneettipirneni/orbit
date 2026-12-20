import { useAsyncRead } from "@orbit/react-hooks";
import { useState } from "react";
import { request } from "../../lib/api";

const loadFields = (_: unknown, signal?: AbortSignal) => request("checkFields", {}, signal);
export function useDuplicateCriteria(profile: string, initialQuery = "") {
  const { data: fields, error } = useAsyncRead(loadFields, profile, 0);
  const [chosen, choose] = useState("");
  const [query, setQuery] = useState(initialQuery);
  const field = chosen || (fields?.includes("Front") ? "Front" : fields?.[0] || "");
  return { fields: fields ?? [], field, choose, error, query, setQuery };
}
