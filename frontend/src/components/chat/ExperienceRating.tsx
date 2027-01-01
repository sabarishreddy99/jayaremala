"use client";

import { useState } from "react";
import { API_BASE_URL } from "@/lib/api/client";
import { useStoredState } from "@/lib/hooks";

/** Experience rating — contextual, appears only after 2+ exchanges. The
 *  rating and the dismissal survive reloads within the session. */
export default function ExperienceRating({ messageCount }: { messageCount: number }) {
  const [ratingRaw, setRatingRaw] = useStoredState("avocado_experience_rating", "", "session");
  const experienceRating = ratingRaw ? Number(ratingRaw) : null;
  const [dismissedRaw, setDismissedRaw] = useStoredState("avocado_rating_dismissed", "", "session");
  const ratingDismissed = dismissedRaw === "1";
  const [ratingHover, setRatingHover] = useState(0);

  function handleRate(star: number) {
    setRatingRaw(String(star));
    fetch(`${API_BASE_URL}/stats/experience-rating`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rating: star }),
    }).catch(() => {});
  }

  return (
    <>
      {messageCount >= 4 && experienceRating === null && !ratingDismissed && (
        <div className="flex items-center justify-center gap-1.5 animate-fade-up">
          <span className="text-nano text-fg-faint">Helpful? Rate Avocado</span>
          <div className="flex items-center gap-0.5">
            {[1,2,3,4,5].map((star) => (
              <button
                key={star}
                onClick={() => handleRate(star)}
                onMouseEnter={() => setRatingHover(star)}
                onMouseLeave={() => setRatingHover(0)}
                aria-label={`Rate ${star} star${star > 1 ? "s" : ""}`}
                className={`text-sm leading-none transition-colors ${
                  star <= (ratingHover || 0) ? "text-accent" : "text-border hover:text-accent/50"
                }`}
              >
                ★
              </button>
            ))}
          </div>
          <button
            onClick={() => setDismissedRaw("1")}
            aria-label="Dismiss rating"
            className="text-micro text-fg-faint hover:text-fg-muted transition-colors leading-none ml-1"
          >
            ×
          </button>
        </div>
      )}
      {experienceRating !== null && (
        <div className="flex items-center justify-center gap-1.5">
          <span className="text-nano text-fg-faint">Thanks for rating!</span>
          <span className="text-xs leading-none">
            {[1,2,3,4,5].map((s) => (
              <span key={s} className={s <= experienceRating ? "text-accent" : "text-border"}>★</span>
            ))}
          </span>
        </div>
      )}
    </>
  );
}
