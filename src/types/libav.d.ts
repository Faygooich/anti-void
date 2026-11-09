/** The parts of libav.js (LGPL, github.com/Yahweasel/libav.js) used to encode music. */
declare module 'libav.js/default-cli' {
  interface Instance {
    writeFile(name: string, data: Uint8Array): Promise<unknown>;
    readFile(name: string): Promise<Uint8Array>;
    ffmpeg(...args: string[]): Promise<number>;
  }
  const LibAV: { LibAV(options: object): Promise<Instance> };
  export default LibAV;
}
