import { useEffect, useState } from "react";

/** `value` once it has stopped changing for `ms`, so typing doesn't send a request per letter */
export const useDebounced = (value: string, ms = 300) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
};
