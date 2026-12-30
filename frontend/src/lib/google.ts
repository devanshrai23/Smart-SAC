import { api } from "@/lib/api";

/** Leave for Google. The API makes the address, and a cookie remembers what must come back to /google-callback. */
export const goToGoogle = async (path: string, body?: { password: string }) => {
  const { url } = await api.post<{ url: string }>(path, body);
  window.location.assign(url);
};
