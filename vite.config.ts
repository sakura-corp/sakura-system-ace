import { defineConfig, type Plugin, type UserConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import electron from "vite-plugin-electron/simple";
import renderer from "vite-plugin-electron-renderer";
import { fileURLToPath, URL } from "node:url";

const alias = {
  "@": fileURLToPath(new URL("./src", import.meta.url)),
};

// O programa das lojas (PC): `npm run dev`, `npm run build`.
const doPC: UserConfig = {
  // Caminhos relativos — o Electron abre o app em produção via "file://",
  // e caminhos absolutos (começando com "/") não resolvem nesse protocolo
  // (tentam ler a partir da raiz do disco, não da pasta do app).
  base: "./",
  plugins: [
    react(),
    tailwindcss(),
    electron({
      main: {
        entry: "electron/main.ts",
      },
      preload: {
        input: "electron/preload.ts",
      },
    }),
    renderer(),
  ],
  resolve: { alias },
};

/**
 * A guarda do celular (#1330): se a ponte do Electron ou o programa do PC
 * entrarem no pacote, o `build:celular` para aqui, dizendo qual arquivo.
 * E a página sai como `index.html`, que é o que um site abre sozinho.
 */
function paginaEGuardaDoCelular(): Plugin {
  const PROIBIDOS = /\/electron\/|__vite-browser-external|\/src\/(App|main)\.tsx$/;
  return {
    name: "sakura-celular",
    enforce: "post",
    configureServer(servidor) {
      servidor.middlewares.use((pedido, _resposta, seguir) => {
        // Toda página pedida aqui é a do celular: sem isto, um endereço sem o
        // "#" (/os) abriria o programa do PC nesta porta.
        if (pedido.headers.accept?.includes("text/html")) pedido.url = "/celular.html";
        seguir();
      });
    },
    generateBundle(_opcoes, pacote) {
      for (const parte of Object.values(pacote)) {
        if (parte.type !== "chunk") continue;
        const proibido = parte.moduleIds.find((id) => PROIBIDOS.test(id.replaceAll("\\", "/")));
        if (proibido) this.error(`O app de celular não pode levar código do PC: ${proibido}`);
        if (parte.code.includes("sakuraApp")) {
          this.error(`Sobrou window.sakuraApp (a ponte do Electron) no app de celular: ${parte.fileName}`);
        }
      }
      const pagina = pacote["celular.html"];
      if (pagina) pagina.fileName = "index.html";
    },
  };
}

// O app de celular (Leva 9): o mesmo `src/lib`, `src/schemas` e peças, sem os
// plugins do Electron. `npm run dev:celular` e `npm run build:celular`.
const doCelular: UserConfig = {
  base: "./",
  plugins: [react(), tailwindcss(), paginaEGuardaDoCelular()],
  resolve: { alias },
  // O que é reaproveitado do PC pergunta por `window.sakuraApp?.…` antes de
  // usar a ponte. Aqui a pergunta já sai respondida: não existe.
  define: { "window.sakuraApp": "undefined" },
  // Porta e cache próprios, pra rodar junto com o `npm run dev` do PC.
  server: { port: 5180, strictPort: true },
  cacheDir: "node_modules/.vite-celular",
  build: {
    // Dentro de `release/`, que já fica fora do Git e do lint. Nunca em
    // `dist/`: o instalador do PC leva aquela pasta inteira.
    outDir: "release/celular",
    emptyOutDir: true,
    rollupOptions: { input: "celular.html" },
  },
};

export default defineConfig(({ mode }) => (mode === "celular" ? doCelular : doPC));
