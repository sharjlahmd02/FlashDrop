import { BrowserRouter, Routes, Route } from "react-router-dom";
import Shell from "./components/Shell.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import UnsupportedBrowser from "./components/UnsupportedBrowser.jsx";
import Home from "./pages/Home.jsx";
import Send from "./pages/Send.jsx";
import Receive from "./pages/Receive.jsx";
import NotFound from "./pages/NotFound.jsx";
import { isWebRTCSupported } from "./lib/browserSupport";

export default function App() {
  const supported = isWebRTCSupported();

  return (
    <ErrorBoundary>
      <BrowserRouter>
        <Shell>
          {supported ? (
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/send" element={<Send />} />
              <Route path="/receive" element={<Receive />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          ) : (
            <UnsupportedBrowser />
          )}
        </Shell>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
