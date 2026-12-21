import { useEffect, useState } from "react";
import type { Key, Translate } from "../i18n";
import { assessDevice, formatBytes, type DeviceFacts, type DeviceVerdict, type Reason } from "./capability";
import { collectDeviceFacts } from "./collect";
import { PhotosPanel } from "./PhotosPanel";
import { ProjectsPanel } from "./ProjectsPanel";
import { VideoPanel } from "./video/VideoPanel";
import "./capture.css";

const REASON_KEYS: Record<Reason, Key> = {
  no_webgpu: "capture.reason.no_webgpu",
  mobile: "capture.reason.mobile",
  small_binding: "capture.reason.small_binding",
  low_storage: "capture.reason.low_storage",
  not_isolated: "capture.reason.not_isolated",
};

/** 3D Capture, milestone 1.2: photos with their quality check, and whether this device can run the fast 3D mode. */
export default function CaptureWorkbench({ t }: { t: Translate }) {
  const facts = useDeviceFacts();
  const verdict = facts ? assessDevice(facts) : null;
  return (
    <section className="capture" aria-labelledby="capture-title">
      <h2 id="capture-title">
        {t("capture.title")} <span className="capture__badge">{t("capture.badge")}</span>
      </h2>
      <p>{t("capture.intro")}</p>
      <p className="capture__muted">{t("capture.soon")}</p>
      <ProjectsPanel t={t} />
      <PhotosPanel t={t} verdict={verdict} />
      <VideoPanel t={t} facts={facts} />
      <DevicePanel t={t} facts={facts} verdict={verdict} />
    </section>
  );
}

/** What this browser and device can do, read once (the adapter name stays on this page). */
function useDeviceFacts(): DeviceFacts | null {
  const [facts, setFacts] = useState<DeviceFacts | null>(null);
  useEffect(() => {
    let alive = true;
    void collectDeviceFacts().then((f) => alive && setFacts(f));
    return () => {
      alive = false;
    };
  }, []);
  return facts;
}

function DevicePanel({ t, facts, verdict }: { t: Translate; facts: DeviceFacts | null; verdict: DeviceVerdict | null }) {
  const yesNo = (v: boolean) => t(v ? "capture.yes" : "capture.no");
  return (
    <section className="capture__device" aria-labelledby="capture-device">
      <h3 id="capture-device">{t("capture.device")}</h3>
      {!facts || !verdict ? (
        <p role="status">{t("capture.checking")}</p>
      ) : (
        <>
          <p className={`capture__verdict capture__verdict--${verdict.fast}`} role="status">
            {t(`capture.verdict.${verdict.fast}` as Key)}
          </p>
          <dl className="capture__facts">
            <dt>{t("capture.webgpu")}</dt>
            <dd>{yesNo(facts.hasWebGpu)}</dd>
            {facts.adapter && (
              <>
                <dt>{t("capture.adapter")}</dt>
                <dd>{[facts.adapter.vendor, facts.adapter.architecture].filter(Boolean).join(" ") || "?"}</dd>
              </>
            )}
            {facts.limits && (
              <>
                <dt>{t("capture.bufferLimit")}</dt>
                <dd>{formatBytes(facts.limits.maxBufferSize)}</dd>
                <dt>{t("capture.bindingLimit")}</dt>
                <dd>{formatBytes(facts.limits.maxStorageBufferBindingSize)}</dd>
              </>
            )}
            {facts.storage && (
              <>
                <dt>{t("capture.storageFree")}</dt>
                <dd>{formatBytes(Math.max(0, facts.storage.quota - facts.storage.usage))}</dd>
              </>
            )}
            <dt>{t("capture.isolated")}</dt>
            <dd>{yesNo(facts.crossOriginIsolated)}</dd>
          </dl>
          {verdict.reasons.length > 0 && (
            <ul className="capture__reasons">
              {verdict.reasons.map((r) => (
                <li key={r}>{t(REASON_KEYS[r])}</li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
