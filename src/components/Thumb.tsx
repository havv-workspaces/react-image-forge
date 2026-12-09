import { FileImage } from "lucide-react";
import { useEffect, useState } from "react";
import { thumbnailable } from "../thumb";

interface Props {
  file: File;
  src: string | undefined;
}

/** Local preview of the source file (blob URL, never sent anywhere); the icon stands in whenever a preview is unsafe or fails. */
export function Thumb({ file, src }: Props) {
  const ok = thumbnailable(file, src);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!ok) return;
    const u = URL.createObjectURL(file);
    setUrl(u);
    setFailed(false);
    return () => {
      URL.revokeObjectURL(u);
      setUrl(null);
    };
  }, [file, ok]);

  return (
    <span className="row__thumb" aria-hidden="true">
      {url && !failed ? <img src={url} alt="" width={48} height={48} decoding="async" onError={() => setFailed(true)} /> : <FileImage size={22} />}
    </span>
  );
}
