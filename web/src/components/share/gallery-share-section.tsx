"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/auth/auth-provider";
import { fetchDesign } from "@/lib/api/designs";
import { ApiError } from "@/lib/api/errors";
import { publishToGallery, unpublishGalleryPost, type GalleryPost } from "@/lib/api/gallery";
import type { RunSummary } from "@/lib/api/history";
import { verdictLabel } from "@/lib/history-presentation";
import { dateText } from "@/lib/report-presentation";

const REASONS: Record<string, string> = {
  NO_COMPLETED_RUN: "Run a completed simulation on this revision before sharing it on the Gallery.",
  GALLERY_LIMIT_REACHED: "You have reached the maximum number of published designs. Unpublish one first.",
  GALLERY_DAILY_LIMIT: "You can publish at most 5 designs a day. Try again tomorrow.",
  ALREADY_PUBLISHED: "This revision is already published on the Gallery.",
};

type Props = {
  id: string;
  versions?: Array<{ revision: number; createdAt: string }>;
  completedRuns: RunSummary[];
};

export function GalleryShareSection({ id, versions, completedRuns }: Props) {
  const { user } = useAuth();
  const queries = useQueryClient();
  const uid = useId();
  const design = useQuery({
    queryKey: ["design", user?.id, id],
    queryFn: () => fetchDesign(id),
    enabled: !!user,
    retry: false,
  });

  const [title, setTitle] = useState("");
  const [titleTouched, setTitleTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [revision, setRevision] = useState("");
  const [run, setRun] = useState("");
  const [allowRemix, setAllowRemix] = useState(true);
  const [owns, setOwns] = useState(false);
  const [published, setPublished] = useState<GalleryPost | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!titleTouched && design.data?.name) {
      setTitle(design.data.name.slice(0, 100));
    }
  }, [design.data?.name, titleTouched]);

  const publish = useMutation({
    mutationFn: () =>
      publishToGallery(id, {
        title: title.trim(),
        description: description.trim(),
        ...(revision ? { revision: Number(revision) } : {}),
        ...(run ? { run } : {}),
        allowRemix,
        confirmOwnership: true,
      }),
    onSuccess: (post) => {
      setPublished(post);
      setNotice({ ok: true, text: `Shared on Gallery by ${post.ownerName || user?.displayName || "you"}.` });
      void queries.invalidateQueries({ queryKey: ["gallery"] });
    },
    onError: (e) => {
      const reason = e instanceof ApiError ? (e.details as { reason?: string } | undefined)?.reason : undefined;
      setNotice({
        ok: false,
        text: (reason && REASONS[reason]) || (e instanceof ApiError ? e.message : "Could not share on the Gallery. Try again."),
      });
    },
  });

  const unpublish = useMutation({
    mutationFn: (postId: string) => unpublishGalleryPost(postId),
    onSuccess: () => {
      setPublished(null);
      setNotice({ ok: true, text: "Removed from the Gallery." });
      void queries.invalidateQueries({ queryKey: ["gallery"] });
    },
    onError: (e) => {
      setNotice({ ok: false, text: e instanceof ApiError ? e.message : "Could not remove from the Gallery. Try again." });
    },
  });

  const hasCompletedRun = completedRuns.length > 0;
  const hasAngleBrackets = /[<>]/.test(title + description);
  const valid = hasCompletedRun && title.trim().length > 0 && owns && !hasAngleBrackets;
  const sharedByLabel = user?.displayName ? `Shared by ${user.displayName}` : "Public to signed-in users";

  return (
    <section className="stack lg" aria-label="Share on Gallery" data-testid="gallery-share-section">
      <div className="m16-section-head">
        <h2 className="h2">Share on Gallery</h2>
        <p className="hint">
          Publish a frozen copy of your experiment model and simulation result to the community Gallery so all signed-in users can view it and see who shared it. Your private notes and email are never shown.
        </p>
      </div>

      {published ? (
        <div className="panel stack m16-card" data-testid="gallery-share-published">
          <div className="m16-card-head">
            <h3 className="h3">{published.title}</h3>
            <span className="tag ok">Live on Gallery</span>
          </div>
          <p className="hint">
            Shared by <strong>{published.ownerName}</strong>
            {published.ownerUsername ? ` (@${published.ownerUsername})` : ""} · Revision {published.revision} ·{" "}
            {published.allowRemix ? "Remixing allowed" : "View only"}
          </p>
          <div className="m16-card-foot">
            <div className="m16-card-foot-left">
              <Link className="btn btn-primary" href={`/gallery/${published.id}`}>
                View on Gallery →
              </Link>
              <Link className="btn" href="/gallery">
                Browse Gallery
              </Link>
            </div>
            <button
              className="btn m16-btn-revoke"
              type="button"
              disabled={unpublish.isPending}
              onClick={() => unpublish.mutate(published.id)}
            >
              {unpublish.isPending ? "Removing…" : "Unpublish"}
            </button>
          </div>
        </div>
      ) : (
        <form
          className="panel stack m16-card"
          aria-label="Share on Gallery form"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !publish.isPending) publish.mutate();
          }}
        >
          <div className="m16-card-head">
            <h3 className="h3">Publish experiment model</h3>
            <span className="m16-quota-pill">{sharedByLabel}</span>
          </div>

          {!hasCompletedRun && (
            <p className="m16-warn" role="status">
              Run a completed simulation on this design before sharing it on the Gallery.
            </p>
          )}

          <div className="m15-field">
            <label htmlFor={uid + "t"}>Title</label>
            <input
              id={uid + "t"}
              className="r2-input"
              maxLength={100}
              placeholder="Give your experiment model a clear title"
              value={title}
              onChange={(e) => {
                setTitleTouched(true);
                setTitle(e.target.value);
              }}
            />
          </div>

          <div className="m15-field">
            <label htmlFor={uid + "d"}>Description (optional)</label>
            <textarea
              id={uid + "d"}
              className="r2-input"
              rows={3}
              maxLength={1000}
              placeholder="Explain what this experiment tests, key trade-offs, or what you learned…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {hasAngleBrackets && (
            <p className="m16-warn" role="alert" data-testid="gallery-share-angle-error">
              Title and description cannot contain &lt; or &gt; characters. Use words such as &ldquo;under&rdquo; or &ldquo;to&rdquo; instead.
            </p>
          )}

          <div className="m15-pickers">
            <div className="m15-field">
              <label htmlFor={uid + "r"}>Revision</label>
              <select id={uid + "r"} value={revision} onChange={(e) => setRevision(e.target.value)} disabled={!versions}>
                <option value="">Current revision</option>
                {(versions ?? []).map((v) => (
                  <option key={v.revision} value={v.revision}>
                    Revision {v.revision} · {dateText(v.createdAt)}
                  </option>
                ))}
              </select>
            </div>
            <div className="m15-field">
              <label htmlFor={uid + "x"}>Completed result</label>
              <select id={uid + "x"} value={run} onChange={(e) => setRun(e.target.value)} disabled={!hasCompletedRun}>
                <option value="">Latest completed result</option>
                {completedRuns.map((r) => (
                  <option key={r.id} value={r.id}>
                    Revision {r.designRevision} · {dateText(r.createdAt)} · {verdictLabel(r.verdict)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="stack">
            <label className={"m16-check-card" + (allowRemix ? " is-checked" : "")}>
              <input type="checkbox" checked={allowRemix} onChange={(e) => setAllowRemix(e.target.checked)} />
              <span>Let others remix this experiment model into their own designs (with credit to you)</span>
            </label>
            <label className={"m16-check-card" + (owns ? " is-checked" : "")}>
              <input type="checkbox" checked={owns} onChange={(e) => setOwns(e.target.checked)} />
              <span>This design is mine to publish to the community Gallery</span>
            </label>
          </div>

          <div className="m16-card-foot">
            <div className="m16-card-foot-left">
              <button className="btn btn-primary" type="submit" disabled={!valid || publish.isPending}>
                {publish.isPending ? "Sharing…" : "Share on Gallery"}
              </button>
              <Link className="btn" href="/gallery">
                Browse Gallery
              </Link>
            </div>
          </div>
        </form>
      )}

      {notice && (
        <p className={notice.ok ? "m16-notice-ok" : "m16-notice-err"} role={notice.ok ? "status" : "alert"} data-testid="gallery-share-notice">
          {notice.text}
        </p>
      )}
    </section>
  );
}
