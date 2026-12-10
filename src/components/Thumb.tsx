import { FileImage } from "lucide-react";
import { useEffect, useState } from "react";
import { thumbnailable } from "../thumb";
import { cancelThumb, requestThumb } from "../thumbs/client";

interface Props {
  file: File;
  src: string | undefined;
}

const BOX = 48;

/** Local preview of the source file (decoded in a worker, blob URL, never sent anywhere); the icon stands in whenever a preview is unsafe or fails. */
export function Thumb({ file, src }: Props) {
  const ok = thumbnailable(file, src);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!ok) return;
    let alive = true;
    let mine: string | null = null;
    setFailed(false);
    void requestThumb(file, BOX).then((r) => {
      if (!alive) {
        if (r.ok) URL.revokeObjectURL(r.url);
        return;
      }
      if (r.ok) {
        mine = r.url;
        setUrl(r.url);
      } else {
        setFailed(true);
      }
    });
    return () => {
      alive = false;
      cancelThumb(file);
      if (mine) URL.revokeObjectURL(mine);
      setUrl(null);
    };
  }, [file, ok]);

  return (
    <span className="row__thumb" aria-hidden="true">
      {url && !failed ? <img src={url} alt="" width={BOX} height={BOX} decoding="async" onError={() => setFailed(true)} /> : <FileImage size={22} />}
    </span>
  );
}
