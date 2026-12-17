import React from 'react';
import ForgeReconciler from '@forge/react';
import { Placeholder } from './components/Placeholder';

const App = () => <Placeholder title="AI-Fit settings" body="Settings and demo data arrive in the next build." />;

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
