import { useContext } from "react";
import { catSrc } from "../theme/catSrc";
import { ThemeContext } from "../theme/ThemeContext";

/** The cat above the steps of an empty area, drawn in the style of the current scene. Decorative. */
export function Cat() {
  const theme = useContext(ThemeContext);
  return <img className="cat cat--large" src={catSrc(theme)} alt="" aria-hidden="true" width={192} height={192} decoding="async" />;
}
