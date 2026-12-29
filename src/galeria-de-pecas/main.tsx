// A mostra das peças do visual novo (#990). NÃO faz parte do programa das
// lojas: nada do programa importa esta pasta, então ela não entra no
// instalador. Só abre pelo servidor de desenvolvimento, em
// docs/referencia/visual-novo/pecas.html (as do celular: `pecas.html?celular`).
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, MemoryRouter } from "react-router-dom";
import "@fontsource-variable/inter";
import "@fontsource-variable/plus-jakarta-sans";
import "../styles/globals.css";
import { AvisosQueSomem } from "@/components/AvisoQueSome";
import { aplicarTemaGuardado } from "@/lib/tema";

aplicarTemaGuardado();

const celular = new URLSearchParams(window.location.search).has("celular");
// Só carrega a mostra pedida: a do celular traz um CSS que muda o texto
// secundário, e ele não pode aparecer nas peças do PC.
const mostra = celular
  ? import("./GaleriaCelular").then((m) => <m.GaleriaCelular />)
  : import("./GaleriaDePecas").then((m) => <m.GaleriaDePecas />);

void mostra.then((pagina) =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      {celular ? (
        // O roteador do app, pra conferir também o voltar do Android.
        <HashRouter>{pagina}</HashRouter>
      ) : (
        <MemoryRouter>
          <AvisosQueSomem />
          {pagina}
        </MemoryRouter>
      )}
    </StrictMode>,
  ),
);
