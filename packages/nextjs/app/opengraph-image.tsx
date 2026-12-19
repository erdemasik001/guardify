import { ImageResponse } from "next/og";

export const alt = "Guardify: limits control how much, Guardify also controls where";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Preview image for shared links. */
export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: 90,
        background: "#212638",
        color: "#f9fbff",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 28, fontSize: 60 }}>
        <svg width="96" height="96" viewBox="4 4 24 24">
          <path
            d="M16 5.5c2.6 2.2 5.6 3.4 9 3.5v7c0 5.2-3.5 9-9 11-5.5-2-9-5.8-9-11V9c3.4-.1 6.4-1.3 9-3.5Z"
            fill="#34eeb6"
          />
          <path
            d="m11.8 16.2 3 3 5.6-6"
            fill="none"
            stroke="#212638"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Guardify
      </div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: 50, fontSize: 64, lineHeight: 1.25 }}>
        <div style={{ display: "flex" }}>Limits control how much.</div>
        <div style={{ display: "flex", color: "#34eeb6" }}>Guardify also controls where.</div>
      </div>
      <div style={{ display: "flex", marginTop: 44, fontSize: 32, color: "#b9c6e4" }}>
        A wallet for AI agents · Base Sepolia
      </div>
    </div>,
    size,
  );
}
