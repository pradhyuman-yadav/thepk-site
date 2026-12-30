import Navigation from './Navigation';
import DarkModeToggle from './DarkModeToggle';
import MotionToggle from './MotionToggle';
import NewspaperBackdrop from './NewspaperBackdrop';

// Focus without touching the address, which the router would treat as a page change
const skipToMain = (event) => {
  event.preventDefault();
  const main = document.getElementById('main');
  main.focus();
  main.scrollIntoView();
};

// One open composition: expressive type fills the margins, the content column sits directly on the
// background with the section links set as a line of type, and the nameplate runs down the right.
// Elements marked data-backdrop-avoid are kept clear of the background type.
const Layout = ({ children }) => (
  <div className="layout">
    <a href="#main" className="skip-link" onClick={skipToMain}>
      Skip to content
    </a>
    <NewspaperBackdrop />

    <div className="page-container" data-backdrop-avoid="">
      <header className="site-ribbon">
        <Navigation />
        <div className="site-controls">
          <MotionToggle />
          <DarkModeToggle />
        </div>
      </header>
      <main id="main" className="main-content" tabIndex={-1}>{children}</main>
    </div>

    {/* Brand wordmark, not a heading: each page owns its single <h1> */}
    <aside className="name-branding" data-backdrop-avoid="" aria-label="Site name">
      <p className="site-title-vertical">Pradhyuman Yadav</p>
    </aside>
  </div>
);

export default Layout;
