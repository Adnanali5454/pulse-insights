/** Our event type -> [Meta event name, standard or custom]. Used by the browser Pixel and the server. */
export const META_EVENTS: Record<string, [string, "standard" | "custom"]> = {
  page_view: ["PageView", "standard"],
  view_content: ["ViewContent", "standard"],
  lead: ["Lead", "standard"],
  schedule: ["Schedule", "standard"],
  subscribe: ["Subscribe", "standard"],
  registration: ["CompleteRegistration", "standard"],
  contact: ["Contact", "standard"],
  intake_start: ["IntakeStart", "custom"],
  intake_step: ["IntakeStep", "custom"],
  outline_viewed: ["OutlineViewed", "custom"],
  video_complete: ["VideoWatched", "custom"],
}
