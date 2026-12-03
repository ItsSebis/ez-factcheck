import { registerBackground, type BackgroundApi } from "./background-logic";

registerBackground(chrome as unknown as BackgroundApi);
