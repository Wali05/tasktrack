/*
 * Tells other open tabs about sign-in/sign-out, so logging out in one tab signs out the
 * rest instead of leaving them showing protected data until their next request fails.
 * BroadcastChannel never delivers a message to the tab that sent it.
 */
type AuthEvent = "logout" | "login";

const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("tasktrack-auth");

export function broadcastAuth(event: AuthEvent): void {
  channel?.postMessage(event);
}

export function onAuthBroadcast(handler: (event: AuthEvent) => void): () => void {
  if (!channel) return () => {};
  const listener = (e: MessageEvent) => {
    if (e.data === "logout" || e.data === "login") handler(e.data);
  };
  channel.addEventListener("message", listener);
  return () => channel.removeEventListener("message", listener);
}
