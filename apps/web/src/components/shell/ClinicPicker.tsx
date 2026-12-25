import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { chooseClinic, chosenClinic } from "@/lib/session";

/** Which clinic you're working for. Anyone can choose, because there's no sign-in. */
export function ClinicPicker() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["clinics"], queryFn: api.clinics, staleTime: Infinity });
  const [slug, setSlug] = useState(chosenClinic);
  if (!data?.length) return null;
  return (
    <label className="pick">
      Working at
      <select
        value={(data.find((c) => c.slug === slug) ?? data[0]).slug}
        onChange={(e) => {
          chooseClinic(e.target.value);
          setSlug(e.target.value);
          for (const key of ["reviews", "metrics"]) void qc.resetQueries({ queryKey: [key] });
        }}
      >
        {data.map((c) => (
          <option key={c.slug} value={c.slug}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
