import { Image } from 'lucide-react';
import {
  seasonalBannerSource,
  seasonalCampaigns,
  type SeasonalCampaign,
} from '@/lib/seasonal-campaigns';

export function SeasonalStarters({
  onSelect,
  disabled = false,
}: {
  onSelect: (starter: SeasonalCampaign) => void;
  disabled?: boolean;
}) {
  return (
    <section className="seasonal-starters" aria-label="Seasonal drafts">
      <div className="seasonal-starters-heading">
        <Image size={19} aria-hidden="true" />
        <div>
          <strong>Seasonal drafts</strong>
          <p>
            Start with an editable idea. Package selection, prices and discounts are yours to
            confirm.
          </p>
        </div>
      </div>
      <div className="seasonal-starters-grid">
        {seasonalCampaigns.map((starter) => (
          <button
            type="button"
            key={starter.id}
            disabled={disabled}
            onClick={() => onSelect(starter)}
          >
            <img
              src={seasonalBannerSource(starter)}
              alt=""
              width={1080}
              height={1080}
              loading="lazy"
            />
            <span>{starter.title}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
