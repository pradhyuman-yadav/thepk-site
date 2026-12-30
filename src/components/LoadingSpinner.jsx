/** Shown while a page's code or content is on its way. */
const LoadingSpinner = ({ title }) => (
  <div className="loading-spinner-container">
    {title && <h1 className="visually-hidden">{title}</h1>}
    <div className="loading-spinner" role="status">
      <div className="spinner"></div>
      <p>Loading content...</p>
    </div>
  </div>
);

export default LoadingSpinner;
