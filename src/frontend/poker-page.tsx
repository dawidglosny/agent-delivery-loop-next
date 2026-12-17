import React from 'react';
import ForgeReconciler from '@forge/react';
import { Placeholder } from './components/Placeholder';

const App = () => <Placeholder title="Task Poker" body="The sprint session view arrives in the next build." />;

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
