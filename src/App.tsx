import { Routes, Route } from 'react-router-dom';
import LandingPage from './pages/LandingPage';
import PlannerPage from './pages/PlannerPage';
import ResultPage from './pages/ResultPage';
import SavedPage from './pages/SavedPage';
import PrivacyPage from './pages/PrivacyPage';
import TermsPage from './pages/TermsPage';
import DisclaimerPage from './pages/DisclaimerPage';
import SuccessPage from './pages/SuccessPage';
import SharedPage from './pages/SharedPage';

function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/plan" element={<PlannerPage />} />
      <Route path="/result" element={<ResultPage />} />
      <Route path="/saved" element={<SavedPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/disclaimer" element={<DisclaimerPage />} />
      <Route path="/success" element={<SuccessPage />} />
      <Route path="/s/:id" element={<SharedPage />} />
    </Routes>
  );
}

export default App;