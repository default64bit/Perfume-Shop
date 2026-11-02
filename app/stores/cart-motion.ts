import { defineStore } from "pinia";
import {
  BELL_MS,
  FLIGHT_MS,
  FLIGHT_SIZE,
  RING_MS,
  SPARKLE_MS,
  bellFrames,
  center,
  flightFrames,
  sparkleTargets,
} from "~~/shared/utils/cart-motion";

export interface FlightRequest {
  /** The element the bottle lifts off (the perfume's image area). */
  from: Element;
  /** The thumbnail (the perfume's primary image). */
  imageUrl: string;
}

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The visible cart control: the header button on desktop or the Cart tab on phones (the other has no box). */
function targetElement(): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>("[data-cart-target]")) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return el;
  }
  return null;
}

/**
 * Client state of the add-to-cart motion (shop-page spec "Add-to-cart motion"). `inflight` counts
 * bottles whose flight has not landed: the counter shows the cart's total minus these, so it changes
 * at the moment of landing, not at the click. Without motion (reduced motion, no cart control on
 * screen, no Web Animations) nothing flies, the counter changes at once and a brief ring marks it.
 */
export const useCartMotionStore = defineStore("cart-motion", {
  state: () => ({ inflight: 0, ringAt: 0 }),
  actions: {
    /** Plays the motion for one bottle that the cart has just accepted. */
    play({ from, imageUrl }: FlightRequest) {
      const target = import.meta.client ? targetElement() : null;
      if (!target || reduced() || typeof Element.prototype.animate !== "function") {
        this.ring();
        return;
      }
      this.inflight += 1;
      const start = center(from.getBoundingClientRect());
      const end = center(target.getBoundingClientRect());

      const ghost = document.createElement("img");
      ghost.src = imageUrl;
      ghost.alt = "";
      ghost.setAttribute("aria-hidden", "true");
      ghost.setAttribute("data-slot", "cart-flight");
      Object.assign(ghost.style, {
        position: "fixed",
        left: "0",
        top: "0",
        width: `${FLIGHT_SIZE}px`,
        height: `${FLIGHT_SIZE}px`,
        borderRadius: "16px",
        objectFit: "cover",
        pointerEvents: "none",
        zIndex: "2147483000",
        willChange: "transform, opacity",
      });
      document.body.append(ghost);
      const flight = ghost.animate(flightFrames(start, end), { duration: FLIGHT_MS, easing: "linear", fill: "forwards" });
      const land = () => {
        ghost.remove();
        this.inflight = Math.max(0, this.inflight - 1);
        this.react(target);
      };
      flight.onfinish = land;
      flight.oncancel = land;
    },
    /** The cart's reaction on landing: the bell swings and eight sparkles burst. */
    react(target: HTMLElement) {
      const bell = target.querySelector<HTMLElement>("[data-cart-bell]");
      bell?.animate(bellFrames(), { duration: BELL_MS, easing: "ease-in-out" });
      const origin = center(target.getBoundingClientRect());
      for (const spot of sparkleTargets()) {
        const spark = document.createElement("span");
        spark.setAttribute("aria-hidden", "true");
        spark.setAttribute("data-slot", "cart-sparkle");
        Object.assign(spark.style, {
          position: "fixed",
          left: `${origin.x - 3}px`,
          top: `${origin.y - 3}px`,
          width: "6px",
          height: "6px",
          borderRadius: "9999px",
          background: "var(--shop-ink, currentColor)",
          pointerEvents: "none",
          zIndex: "2147483000",
        });
        document.body.append(spark);
        const burst = spark.animate(
          [
            { transform: "translate(0, 0) scale(1)", opacity: 1 },
            { transform: `translate(${spot.x}px, ${spot.y}px) scale(0.2)`, opacity: 0 },
          ],
          { duration: SPARKLE_MS, easing: "ease-out", fill: "forwards" },
        );
        burst.onfinish = () => spark.remove();
        burst.oncancel = () => spark.remove();
      }
    },
    /** The reduced-motion counter change: a brief colour ring instead of any movement. */
    ring() {
      this.ringAt = Date.now();
      setTimeout(() => {
        if (Date.now() - this.ringAt >= RING_MS - 20) this.ringAt = 0;
      }, RING_MS);
    },
  },
});
