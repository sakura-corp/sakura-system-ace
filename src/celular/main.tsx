import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { aplicarTemaGuardado } from "@/lib/tema";
import "@fontsource-variable/inter";
import "@fontsource-variable/plus-jakarta-sans";
import "@/styles/globals.css";
import "./pecas/pecas.css";
import { Celular } from "./Celular";

// A entrada do app de celular (Leva 9, #1330), pelo `celular.html`. A do PC é
// o `src/main.tsx`; as duas usam o mesmo banco, login e permissões.
aplicarTemaGuardado();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <HashRouter>
      <AuthProvider>
        <Celular />
      </AuthProvider>
    </HashRouter>
  </StrictMode>,
);
