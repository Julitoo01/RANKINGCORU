import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { authFetch } from "../utils/authFetch";
import { Skeleton, EmptyState } from "../components/UiStates";
import { translations } from "../i18n/translations";

// «Tu temporada»: la tarjeta resumen para compartir (título, números y mejor momento).
const NAVY = "#061b3a";
const LIME = "#d7f34a";
const SOFT = "#c9d6ee";
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const wrapLines = (ctx, text, maxWidth) => {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  words.forEach((word) => {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  });
  if (line) lines.push(line);
  return lines;
};

// Dibuja la tarjeta en un PNG de 1080×1350 (formato de historia/post) para compartirla.
const drawCard = (wrapped, t) => {
  const W = 1080;
  const H = 1350;
  const pad = 80;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const { stats, content } = wrapped;

  ctx.fillStyle = NAVY;
  ctx.fillRect(0, 0, W, H);
  // Pelota de pádel de fondo (con sus costuras)
  const bx = W - 110;
  const by0 = 160;
  const br = 210;
  ctx.save();
  ctx.beginPath();
  ctx.arc(bx, by0, br, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(215,243,74,0.09)";
  ctx.fill();
  ctx.clip();
  ctx.strokeStyle = "rgba(255,255,255,0.10)";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(bx - br * 1.15, by0, br * 0.95, -0.7, 0.7);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(bx + br * 1.15, by0, br * 0.95, Math.PI - 0.7, Math.PI + 0.7);
  ctx.stroke();
  ctx.restore();

  let y = pad + 20;
  ctx.fillStyle = LIME;
  ctx.font = `900 30px ${FONT}`;
  ctx.fillText(`FUERA DE PISTA · ${wrapped.season.name.toUpperCase()}`, pad, y);

  y += 90;
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 76px ${FONT}`;
  ctx.fillText(wrapped.nickname, pad, y);

  y += 70;
  ctx.fillStyle = SOFT;
  ctx.font = `800 30px ${FONT}`;
  ctx.fillText(t.titleKicker.toUpperCase(), pad, y);

  ctx.fillStyle = LIME;
  ctx.font = `900 84px ${FONT}`;
  wrapLines(ctx, content.title.title, W - pad * 2).forEach((line) => {
    y += 92;
    ctx.fillText(line, pad, y);
  });
  y += 52;
  ctx.fillStyle = SOFT;
  ctx.font = `700 32px ${FONT}`;
  ctx.fillText(content.title.why, pad, y);

  // Números
  y += 60;
  const boxes = statBoxes(wrapped, t);
  const gap = 24;
  const bw = (W - pad * 2 - gap) / 2;
  const bh = 150;
  boxes.forEach((box, i) => {
    const x = pad + (i % 2) * (bw + gap);
    const by = y + Math.floor(i / 2) * (bh + gap);
    ctx.fillStyle = "rgba(255,255,255,0.07)";
    ctx.beginPath();
    ctx.roundRect(x, by, bw, bh, 28);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 60px ${FONT}`;
    ctx.fillText(box.value, x + 32, by + 80);
    ctx.fillStyle = SOFT;
    ctx.font = `700 28px ${FONT}`;
    ctx.fillText(box.label, x + 32, by + 122);
  });
  y += bh * 2 + gap + 80;

  const momentLines = wrapLines((ctx.font = `600 36px ${FONT}`, ctx), content.momento, W - pad * 2 - 30).slice(0, 4);
  ctx.fillStyle = LIME;
  ctx.fillRect(pad, y - 36, 6, momentLines.length * 50 - 4);
  ctx.fillStyle = "#ffffff";
  momentLines.forEach((line) => {
    ctx.fillText(line, pad + 30, y);
    y += 50;
  });

  const chips = [
    stats.best_partner && `${t.bestPartner} ${stats.best_partner.name}`,
    stats.nemesis && `${t.nemesis} ${stats.nemesis.name}`,
  ].filter(Boolean);
  if (chips.length) {
    y += 30;
    ctx.font = `800 30px ${FONT}`;
    let cx = pad;
    chips.forEach((chip) => {
      const w = ctx.measureText(chip).width + 48;
      if (cx + w > W - pad) {
        cx = pad;
        y += 76;
      }
      ctx.fillStyle = "rgba(255,255,255,0.09)";
      ctx.beginPath();
      ctx.roundRect(cx, y - 42, w, 60, 30);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(chip, cx + 24, y - 2);
      cx += w + 16;
    });
    y += 40;
  }

  if (content.cierre && y < H - pad - 140) {
    y += 40;
    ctx.fillStyle = SOFT;
    ctx.font = `italic 600 32px ${FONT}`;
    wrapLines(ctx, content.cierre, W - pad * 2)
      .slice(0, 2)
      .forEach((line) => {
        ctx.fillText(line, pad, y);
        y += 46;
      });
  }

  ctx.fillStyle = LIME;
  ctx.font = `900 28px ${FONT}`;
  ctx.fillText(t.footer.toUpperCase(), pad, H - pad);
  return canvas;
};

const statBoxes = (wrapped, t) => {
  const { stats } = wrapped;
  return [
    { value: String(stats.played), label: t.played },
    { value: `${stats.win_pct}%`, label: t.winPct.replace("{n}", stats.wins) },
    {
      value: wrapped.position ? `${wrapped.position}º` : "—",
      label: wrapped.position ? t.position.replace("{total}", wrapped.total).replace("{level}", wrapped.level) : t.noPosition,
    },
    { value: String(stats.longest_streak), label: t.streak },
  ];
};

export const Temporada = () => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const language = localStorage.getItem("language") || "es";
  const t = (translations[language] || translations.es).wrapped;

  const [seasonId, setSeasonId] = useState("");
  const [seasons, setSeasons] = useState([]);
  const [wrapped, setWrapped] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    const query = seasonId ? `?season_id=${seasonId}` : "";
    authFetch(`${backendUrl}/api/me/wrapped${query}`)
      .then((data) => {
        if (!alive || !data) return;
        setSeasons(data.seasons || []);
        setWrapped(data.wrapped);
        if (!seasonId && data.wrapped) setSeasonId(String(data.wrapped.season.id));
      })
      .catch((err) => alive && setError(err.message || t.error))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [seasonId]);

  const shareText = () =>
    `${t.shareIntro.replace("{season}", wrapped.season.name)} «${wrapped.content.title.title}» 🏆\n${window.location.origin}`;

  const shareImage = async () => {
    setSharing(true);
    try {
      const canvas = drawCard(wrapped, t);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      const file = new File([blob], `fuera-de-pista-${wrapped.season.name}.png`.replace(/\s+/g, "-"), {
        type: "image/png",
      });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: shareText() });
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = file.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }
    } catch (err) {
      if (err?.name !== "AbortError") setError(t.shareError);
    } finally {
      setSharing(false);
    }
  };

  const shareWhatsApp = () => {
    window.open(`https://wa.me/?text=${encodeURIComponent(shareText())}`, "_blank", "noopener");
  };

  const content = wrapped?.content;
  const stats = wrapped?.stats;

  return (
    <section className="wr-page">
      <div className="cr-head">
        <span className="cr-kicker">{t.kicker}</span>
        {seasons.length > 1 && (
          <select
            className="rk-season-link wr-select"
            value={seasonId}
            onChange={(event) => setSeasonId(event.target.value)}
            aria-label={t.season}
          >
            {seasons.map((season) => (
              <option key={season.id} value={season.id}>
                {season.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {loading && <Skeleton variant="cards" count={2} label={t.loading} />}
      {!loading && error && <div className="error-message">{error}</div>}
      {!loading && !error && !wrapped && (
        <EmptyState icon="ball" title={t.emptyTitle} text={t.emptyText}>
          <Link to="/open-matches" className="pd-btn primary">
            {t.play}
          </Link>
        </EmptyState>
      )}

      {!loading && wrapped && content && (
        <>
          <article className="wr-card">
            <span className="wr-brand">
              Fuera de Pista · {wrapped.season.name}
              {wrapped.season.is_active && <em> · {t.soFar}</em>}
            </span>
            <h1 className="wr-name">{wrapped.nickname}</h1>
            <span className="wr-label">{t.titleKicker}</span>
            <p className="wr-title">{content.title.title}</p>
            <p className="wr-why">{content.title.why}</p>

            <div className="wr-stats">
              {statBoxes(wrapped, t).map((box) => (
                <div key={box.label} className="wr-stat">
                  <strong>{box.value}</strong>
                  <span>{box.label}</span>
                </div>
              ))}
            </div>

            <p className="wr-text">{content.intro}</p>
            <p className="wr-text">{content.titulo}</p>
            <p className="wr-text wr-moment">{content.momento}</p>

            {(stats.best_partner || stats.nemesis) && (
              <div className="wr-chips">
                {stats.best_partner && (
                  <span>
                    {t.bestPartner} <strong>{stats.best_partner.name}</strong>
                  </span>
                )}
                {stats.nemesis && (
                  <span>
                    {t.nemesis} <strong>{stats.nemesis.name}</strong>
                  </span>
                )}
              </div>
            )}
            <p className="wr-close">{content.cierre}</p>
          </article>

          <div className="cr-actions">
            <button type="button" className="pd-btn primary" onClick={shareImage} disabled={sharing}>
              {sharing ? t.preparing : t.shareImage}
            </button>
            <button type="button" className="pd-btn" onClick={shareWhatsApp}>
              {t.shareWhatsApp}
            </button>
          </div>
          <p className="cr-note">{content.source === "ai" ? t.noteAi : t.noteTemplates}</p>
        </>
      )}
    </section>
  );
};
