// The build's settings the page reads, from VITE_ variables of the environment.
interface ImportMetaEnv {
  /** "off" leaves sync and collaboration out of the build; they show otherwise. */
  readonly VITE_NETHER_SYNC?: string;
  /**
   * "web" builds the web app, which its server serves; "mobile" the
   * page of the mobile apps; the desktop app otherwise.
   */
  readonly VITE_NETHER_TARGET?: string;
}
