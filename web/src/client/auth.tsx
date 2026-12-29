import type { ComponentProps } from "react";
import { hydrateRoot } from "react-dom/client";
import Auth from "../ui/Auth";

// The server has already drawn the form; this makes it work.
const props = JSON.parse(document.getElementById("props")!.textContent!) as ComponentProps<typeof Auth>;
hydrateRoot(document.getElementById("root")!, <Auth {...props} />);
