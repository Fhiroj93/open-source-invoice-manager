/** There are no files in the browser. */
export const existsSync = () => false, mkdirSync = () => {}, readFileSync = () => { throw new Error("No files here"); };
export const fileURLToPath = () => "/", pathToFileURL = () => ({ href: "file:///" });
export default { createTransport: () => { throw new Error("Email needs your own server"); } };
