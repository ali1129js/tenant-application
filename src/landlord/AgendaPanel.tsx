import { useEffect, useId, useState, type MouseEvent } from "react";
import agendaConfig from "../data/agenda.json";
import { useI18n } from "../i18n/useI18n";
import { formatDay } from "../lib/dates";
import { buildAgenda } from "./agenda";
import type { LandlordData } from "./schema";
import type { AgendaKind } from "./agenda";

const KIND_KEYS: Record<AgendaKind, string> = {
  viewing: "agenda.viewing",
  tenancyStart: "agenda.tenancyStart",
  tenancyEnd: "agenda.tenancyEnd",
};
import { unitHref } from "./unitFile";

export function AgendaPanel({
  data,
  onOpenUnit,
}: {
  data: LandlordData;
  onOpenUnit: (unitId: string) => void;
}) {
  const { t, tn, lang } = useI18n();
  const titleId = useId();
  const periodId = useId();
  const [days, setDays] = useState(agendaConfig.defaultDays);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const { entries, enquiries } = buildAgenda(data, now, days);

  function unitLink(unitId: string, propertyName: string, unitName: string) {
    return (
      <a
        href={unitHref(unitId)}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          event.preventDefault();
          onOpenUnit(unitId);
        }}
      >
        {propertyName}, {unitName}
      </a>
    );
  }

  function timeLabel(time: string): string {
    if (lang === "de") return time;
    const [h = 0, m = 0] = time.split(":").map(Number);
    return new Date(2000, 0, 1, h, m).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  return (
    <section className="panel agenda-panel" aria-labelledby={titleId}>
      <div className="agenda-header">
        <h2 id={titleId}>{t("agenda.title")}</h2>
        <div className="agenda-period">
          <label htmlFor={periodId}>{t("agenda.period")}</label>
          <select
            id={periodId}
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
          >
            {agendaConfig.periods.map((period) => (
              <option key={period} value={period}>
                {t("agenda.days", { n: period })}
              </option>
            ))}
          </select>
        </div>
      </div>

      {entries.length === 0 && enquiries.length === 0 ? (
        <p>{t("agenda.empty")}</p>
      ) : (
        <>
          {entries.length > 0 ? (
            <ol className="agenda-list">
              {entries.map((entry) => (
                <li key={entry.key}>
                  <time dateTime={entry.time ? entry.date + "T" + entry.time : entry.date}>
                    {formatDay(entry.date, lang)}
                    {entry.time ? ", " + timeLabel(entry.time) : ""}
                  </time>
                  <span>{t(KIND_KEYS[entry.kind])}</span>
                  {unitLink(entry.unitId, entry.propertyName, entry.unitName)}
                </li>
              ))}
            </ol>
          ) : (
            <p>{t("agenda.noDates")}</p>
          )}
          {enquiries.length > 0 && (
            <div className="agenda-enquiries">
              <h3>{t("agenda.enquiries")}</h3>
              <ul className="agenda-list">
                {enquiries.map((group) => (
                  <li key={group.unitId}>
                    {unitLink(group.unitId, group.propertyName, group.unitName)}
                    <span>{tn("agenda.newEnquiries", group.count)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
