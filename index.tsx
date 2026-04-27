
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { NoticeHost } from './components/providers/NoticeHost';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <>
      <NoticeHost />
      <App />
    </>
  </React.StrictMode>
);
