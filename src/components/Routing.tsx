import { Route, Routes } from "react-router";
import { ViewEventPage } from "./ViewEventPage";
import { EditEventPage } from "./EditEventPage";
import { EditDeviceEventPage } from "./EditDeviceEventPage";
import { DuplicateEventPage } from "./DuplicateEventPage";
import { NotificationEventPage } from "./NotificationEventPage";
import { LocalEventPage } from "./LocalEventPage";
import { ROUTES } from "../utils/routingHelper";
import { Index } from "./Index";
import Calendar from "./Calendar";
import { InvitationPanel } from "./InvitationPanel";
import { SchedulingPageEdit } from "./SchedulingPageEdit";
import { BookingPage } from "./BookingPage";
import { BookingNotifications } from "./BookingNotifications";
import { SettingsPage } from "./SettingsPage";
import { DevUiShowcase } from "./DevUiShowcase";

export const Routing = () => {
  return (
    <Routes>
      {import.meta.env.DEV && (
        <Route path="/dev/ui" element={<DevUiShowcase />} />
      )}
      <Route path={`${ROUTES.Settings}/*`} element={<SettingsPage />} />
      <Route
        path={ROUTES.EditDeviceEventPage}
        element={<EditDeviceEventPage />}
      />
      <Route path={ROUTES.EditEventPage} element={<EditEventPage />} />
      <Route
        path={ROUTES.DuplicateEventPage}
        element={<DuplicateEventPage />}
      />
      <Route path={ROUTES.EventPage} element={<ViewEventPage />} />
      <Route
        path="/notification-event/:eventId"
        element={<NotificationEventPage />}
      />
      <Route path={ROUTES.LocalEventPage} element={<LocalEventPage />} />
      <Route path={ROUTES.Notifications} element={<InvitationPanel />} />
      <Route
        path={ROUTES.SchedulingPageCreate}
        element={<SchedulingPageEdit />}
      />
      <Route
        path={ROUTES.SchedulingPageEdit}
        element={<SchedulingPageEdit />}
      />
      <Route path={ROUTES.SchedulingPagePublic} element={<BookingPage />} />
      <Route path={ROUTES.Bookings} element={<BookingNotifications />} />
      <Route path={ROUTES.WeekCalendar} element={<Calendar />} />
      <Route path={ROUTES.MonthCalendar} element={<Calendar />} />
      <Route path={ROUTES.DayCalendar} element={<Calendar />} />
      <Route path="*" element={<Index />} />
    </Routes>
  );
};
