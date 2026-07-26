import { BrowserRouter, Routes, Route } from "react-router-dom";
import Shell from "./components/Shell.jsx";
import Home from "./pages/Home.jsx";
import Send from "./pages/Send.jsx";
import Receive from "./pages/Receive.jsx";

export default function App() {
  return (
    <BrowserRouter>
      <Shell>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/send" element={<Send />} />
          <Route path="/receive" element={<Receive />} />
        </Routes>
      </Shell>
    </BrowserRouter>
  );
}
