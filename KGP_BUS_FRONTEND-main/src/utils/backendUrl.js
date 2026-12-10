const configuredUrl = process.env.REACT_APP_API_URL
  || process.env.REACT_APP_BACKEND_URL
  || process.env.REACT_APP_API_BASE_URL;

export const backendUrl = (configuredUrl || 'http://localhost:5000')
  .replace(/\/+$/, '')
  .replace(/\/api$/, '');
