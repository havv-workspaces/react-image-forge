import { Button, Sheet } from "@workspaces/shared";
import { Download, MapPin } from "lucide-react";
import { useEffect, useState } from "react";
import type { Key, Translate } from "../i18n";
import { inspectFile, verifyFile, type Inspection, type Provenance } from "../meta/api";
import type { Row } from "../state";

interface Props {
  t: Translate;
  row: Row | null;
  onClose: () => void;
  onStrip: (id: string) => void;
}

type Loaded =
  | { status: "loading" }
  | { status: "failed"; unsupported: boolean }
  | { status: "ready"; info: Inspection; prov: Provenance | "unavailable" | null };
type Tagged = { file: File | undefined; state: Loaded };

function Fact({ label, children }: { label: string; children: string }) {
  return (
    <div className="insp__fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function provenanceText(t: Translate, info: Inspection, prov: Loaded & { status: "ready" }): string {
  if (!info.c2pa.present) return t("insp.c2paNone");
  const p = prov.prov;
  if (p === null) return t("insp.c2paPresent", { bytes: info.c2pa.bytes });
  if (p === "unavailable") return t("insp.c2paUnavailable");
  return t(
    p.state === "valid" ? "insp.c2paValid" : p.state === "trusted" ? "insp.c2paTrusted" : p.state === "invalid" ? "insp.c2paInvalid" : p.state === "unreadable" ? "insp.c2paUnreadable" : "insp.c2paNone",
  );
}

/** What a file declares about itself (GPS, camera, XMP, colour profile, Content Credentials), read locally in workers. */
export function InspectorSheet({ t, row, onClose, onStrip }: Props) {
  const file = row?.file;
  const [tagged, setTagged] = useState<Tagged>({ file: undefined, state: { status: "loading" } });
  // what was read belongs to one file; for any other file the sheet is loading (no stale details for a frame)
  const state: Loaded = tagged.file === file ? tagged.state : { status: "loading" };
  const setState = (st: Loaded) => setTagged({ file, state: st });
  const sourceOk = row?.src === "jpeg" || row?.src === "png" || row?.src === "webp";

  useEffect(() => {
    if (!file) return;
    let alive = true;
    setState({ status: "loading" });
    if (!sourceOk) {
      setState({ status: "failed", unsupported: true });
      return;
    }
    void inspectFile(file).then(async (r) => {
      if (!alive) return;
      if (!r.ok) {
        setState({ status: "failed", unsupported: r.code === "unknown_format" });
        return;
      }
      setState({ status: "ready", info: r.value, prov: null });
      if (!r.value.c2pa.present) return;
      // the Content Credentials package loads only now, and only for files that carry a manifest
      const v = await verifyFile(file);
      if (alive) setState({ status: "ready", info: r.value, prov: v.ok ? v.value : "unavailable" });
    });
    return () => {
      alive = false;
    };
  }, [file, sourceOk]);

  const open = row !== null;
  const info = state.status === "ready" ? state.info : null;
  const personal = info ? info.hasGps || info.hasExif || info.hasXmp || info.hasIptc : false;

  return (
    <Sheet open={open} onClose={onClose} title={t("insp.title")} closeLabel={t("insp.close")}>
      {row && <p className="insp__name">{row.file.name}</p>}
      {state.status === "loading" && <p role="status">{t("insp.loading")}</p>}
      {state.status === "failed" && <p role="alert">{state.unsupported ? t("insp.unsupported") : t("insp.failed")}</p>}
      {state.status === "ready" && info && (
        <>
          <section aria-labelledby="insp-privacy">
            <h3 id="insp-privacy" className="insp__h">
              {t("insp.privacy")}
            </h3>
            {info.hasGps && (
              <p className="insp__warn">
                <MapPin size={18} aria-hidden="true" /> {t("insp.gpsWarning")}
              </p>
            )}
            {!personal && <p>{t("insp.noneFound")}</p>}
            <dl className="insp__facts">
              {info.gps && <Fact label={t("insp.gps")}>{`${info.gps.lat.toFixed(5)}, ${info.gps.lon.toFixed(5)}`}</Fact>}
              {info.camera && <Fact label={t("insp.camera")}>{info.camera}</Fact>}
              {info.takenAt && <Fact label={t("insp.taken")}>{info.takenAt}</Fact>}
              {info.software && <Fact label={t("insp.software")}>{info.software}</Fact>}
              {info.orientation && info.orientation !== 1 && <Fact label={t("insp.orientation")}>{t(`insp.o${info.orientation}` as Key)}</Fact>}
              {info.hasXmp && <Fact label={t("insp.xmp")}>{t("insp.yes")}</Fact>}
              {info.hasIptc && <Fact label={t("insp.iptc")}>{t("insp.yes")}</Fact>}
              {info.hasIcc && <Fact label={t("insp.icc")}>{t("insp.yes")}</Fact>}
            </dl>
          </section>
          <section aria-labelledby="insp-c2pa">
            <h3 id="insp-c2pa" className="insp__h">
              {t("insp.c2pa")}
            </h3>
            <p>{provenanceText(t, info, state)}</p>
            {state.prov && state.prov !== "unavailable" && state.prov.state !== "none" && (
              <>
                <dl className="insp__facts">
                  {state.prov.signer && <Fact label={t("insp.signer")}>{state.prov.signer}</Fact>}
                  {state.prov.signedAt && <Fact label={t("insp.signedAt")}>{state.prov.signedAt}</Fact>}
                  {state.prov.claimGenerator && <Fact label={t("insp.generator")}>{state.prov.claimGenerator}</Fact>}
                  {state.prov.actions.length > 0 && <Fact label={t("insp.actions")}>{state.prov.actions.join(", ")}</Fact>}
                </dl>
                {state.prov.aiGenerated && <p className="insp__warn">{t("insp.ai")}</p>}
              </>
            )}
          </section>
          <p className="insp__note">{t("insp.convertNote")}</p>
          {row && (
            <Button variant="primary" onClick={() => onStrip(row.id)}>
              <Download size={18} aria-hidden="true" />
              {t("insp.strip")}
            </Button>
          )}
        </>
      )}
    </Sheet>
  );
}
