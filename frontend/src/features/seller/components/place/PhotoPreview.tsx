import { AssetImage } from "@/components/AssetImage";
import { Card } from "@/components/Card";
import type { SellerPlace } from "../../placeTypes";
import { Chip } from "./fields";

type Props = { place: SellerPlace; shownId: string | null; onShow: (serviceId: string | null) => void };

/** 손님 화면(features/nearby의 가게 상세와 견적)의 사진 자리를 흉내 낸다. 그 화면이 바뀌면 여기도 맞춘다. */
export function PhotoPreview({ place, shownId, onShow }: Props) {
  // 예약을 안 받는 메뉴는 손님에게 보이지 않는다
  const services = place.services.filter((service) => service.isActive);
  const service = services.find(({ serviceId }) => serviceId === shownId);
  const [cover, ...others] = place.photos;
  const isHotel = place.categories.includes("hotel");

  return (
    <div className="lg:sticky lg:top-20">
      <Card title="손님에게 이렇게 보여요">
        <div className="mb-4 flex flex-wrap gap-2">
          <Chip isOn={!service} onClick={() => onShow(null)}>가게 화면</Chip>
          {services.map(({ serviceId, name }) => (
            <Chip key={serviceId} isOn={service?.serviceId === serviceId} onClick={() => onShow(serviceId)}>{name}</Chip>
          ))}
        </div>
        {service ? (
          <div className="grid gap-3">
            <p className="text-base font-bold">{service.name}</p>
            {service.imageUrl && <AssetImage src={service.imageUrl} alt="" className="aspect-[2/1] w-full rounded-2xl object-cover" />}
            <p className="text-xs text-(--sub)">
              {service.imageUrl ? `맞춤 견적에서 이 ${isHotel ? "객실을" : "메뉴를"} 고르면 보여요.` : "사진이 없으면 이름만 보여요."}
            </p>
          </div>
        ) : (
          <div className="grid gap-3">
            {cover && <AssetImage src={cover.imageUrl} alt="" className="aspect-[2/1] w-full rounded-2xl object-cover" />}
            {others.length > 0 && (
              <div className="grid grid-cols-5 gap-2">
                {place.photos.map(({ photoId, imageUrl }) => (
                  <AssetImage key={photoId} src={imageUrl} alt="" className="aspect-[4/3] w-full rounded-lg object-cover" />
                ))}
              </div>
            )}
            <p className="text-xl font-bold">{place.name}</p>
            {place.description && <p className="line-clamp-3 text-sm whitespace-pre-line text-(--sub)">{place.description}</p>}
            {!cover && <p className="text-xs text-(--sub)">사진이 없으면 사진 자리 없이 보여요.</p>}
          </div>
        )}
      </Card>
    </div>
  );
}
