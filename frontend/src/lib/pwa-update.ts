export function requestWorkerActivation(
  registration: Pick<ServiceWorkerRegistration, "waiting">,
  hasController: boolean,
) {
  if (hasController) registration.waiting?.postMessage({ type: "SKIP_WAITING" });
}
