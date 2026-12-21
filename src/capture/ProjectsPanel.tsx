import { saveBlob } from "@workspaces/shared";
import { lazy, Suspense, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Translate } from "../i18n";
import { formatBytes } from "./capability";
import type { Look } from "./export/look";
import { browserRepo, projectsStore, storageSupported } from "./storage/browser";
import type { ProjectRecord } from "./storage/types";

const ModelStudio = lazy(() => import("./export/ModelStudio"));

interface Opened {
  id: string;
  name: string;
  glb: Uint8Array;
  look: Look;
  photoUrl?: string;
}

/** Models saved on this device: open one to look at it again and export, or delete it. Hidden where saving is not possible. */
export function ProjectsPanel({ t }: { t: Translate }) {
  const supported = storageSupported();
  const version = useSyncExternalStore(projectsStore.subscribe, projectsStore.snapshot);
  const [projects, setProjects] = useState<ProjectRecord[] | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [problem, setProblem] = useState(false);

  useEffect(() => {
    if (!supported) return;
    let alive = true;
    void browserRepo()
      ?.list()
      .then((l) => alive && setProjects(l), () => alive && setProjects([]));
    return () => {
      alive = false;
    };
  }, [supported, version]);

  useEffect(
    () => () => {
      if (opened?.photoUrl) URL.revokeObjectURL(opened.photoUrl);
    },
    [opened],
  );

  const open = useCallback(async (id: string) => {
    setProblem(false);
    const r = await browserRepo()?.open(id).catch(() => undefined);
    if (!r) return setProblem(true);
    setOpened({ id, name: r.record.name, glb: r.glb, look: r.record.look, photoUrl: r.photo ? URL.createObjectURL(r.photo) : undefined });
  }, []);
  const remember = useCallback((look: Look) => {
    if (opened) void browserRepo()?.saveLook(opened.id, look);
  }, [opened]);

  if (!supported) return null;
  return (
    <section className="capture__projects" aria-labelledby="capture-projects">
      <h3 id="capture-projects">{t("capture.projects")}</h3>
      <p className="capture__muted">{t("capture.projects.note")}</p>
      {problem && (
        <p className="capture__problem" role="alert">
          {t("capture.projects.loadFailed")}
        </p>
      )}
      {projects !== null && projects.length === 0 && <p className="capture__muted">{t("capture.projects.empty")}</p>}
      {projects !== null && projects.length > 0 && (
        <ul className="capture__list">
          {projects.map((p) => (
            <li key={p.id} className="capture__project" data-id={p.id}>
              <div className="capture__info">
                <p className="capture__name" title={p.name}>
                  {p.name}
                </p>
                <p className="capture__muted">
                  {new Date(p.updatedAt).toLocaleDateString()} · {t("capture.projects.meta", { v: p.vertices, size: formatBytes(p.bytes) })}
                </p>
              </div>
              <button type="button" className="capture__button capture__button--quiet" aria-label={t("capture.projects.openAria", { name: p.name })} onClick={() => void open(p.id)}>
                {t("capture.projects.open")}
              </button>
              {confirming === p.id ? (
                <>
                  <button
                    type="button"
                    className="capture__button"
                    onClick={() => {
                      setConfirming(null);
                      if (opened?.id === p.id) setOpened(null);
                      void browserRepo()?.remove(p.id);
                    }}
                  >
                    {t("capture.projects.confirm")}
                  </button>
                  <button type="button" className="capture__button capture__button--quiet" onClick={() => setConfirming(null)}>
                    {t("capture.projects.keep")}
                  </button>
                </>
              ) : (
                <button type="button" className="capture__button capture__button--quiet" aria-label={t("capture.projects.deleteAria", { name: p.name })} onClick={() => setConfirming(p.id)}>
                  {t("capture.projects.delete")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {opened && (
        <div className="capture__opened" data-project={opened.id}>
          <p>
            <strong>{opened.name}</strong>{" "}
            <button type="button" className="capture__button capture__button--quiet" onClick={() => setOpened(null)}>
              {t("capture.projects.close")}
            </button>{" "}
            <button
              type="button"
              className="capture__button capture__button--quiet"
              onClick={() => saveBlob(new Blob([opened.glb as BlobPart], { type: "model/gltf-binary" }), `${opened.name}.glb`)}
            >
              {t("capture.download")}
            </button>
          </p>
          {opened.photoUrl && <img src={opened.photoUrl} alt="" width={96} height={96} className="capture__thumb" />}
          <Suspense fallback={<p role="status">{t("capture.checking")}</p>}>
            <ModelStudio key={opened.id} t={t} glb={opened.glb} baseName={opened.name} initialLook={opened.look} onLookChange={remember} />
          </Suspense>
        </div>
      )}
    </section>
  );
}
