import { BrowserRouter, Route, Routes } from "react-router";
import { AppLayout } from "./components/AppLayout.tsx";
import { PublicOnly, RequireAuth } from "./components/RouteGuards.tsx";
import { LoginPage, SignupPage } from "./pages/AuthPages.tsx";
import { NotFoundPage } from "./pages/NotFoundPage.tsx";
import { SummaryPage } from "./pages/SummaryPage.tsx";
import { TaskDetailPage } from "./pages/TaskDetailPage.tsx";
import { TasksPage } from "./pages/TasksPage.tsx";
import { TimerProvider } from "./timer/TimerContext.tsx";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
        <Route path="/signup" element={<PublicOnly><SignupPage /></PublicOnly>} />
        <Route
          element={
            <RequireAuth>
              <TimerProvider>
                <AppLayout />
              </TimerProvider>
            </RequireAuth>
          }
        >
          <Route index element={<TasksPage />} />
          <Route path="tasks/:id" element={<TaskDetailPage />} />
          <Route path="summary" element={<SummaryPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}
