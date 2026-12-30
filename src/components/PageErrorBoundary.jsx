import { Component } from 'react';

/** Keeps the menu and the rest of the site working when one page fails. */
class PageErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="error-page">
        <header className="page-header">
          <h1 className="page-title">This page stopped working</h1>
        </header>
        <p className="state-msg" role="alert">
          Something on this page went wrong. The rest of the site still works.{' '}
          <button type="button" className="text-button" onClick={() => window.location.reload()}>
            Reload the page
          </button>
        </p>
      </div>
    );
  }
}

export default PageErrorBoundary;
