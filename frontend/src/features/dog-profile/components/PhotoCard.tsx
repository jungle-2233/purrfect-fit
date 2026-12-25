import { Card } from "@/components/Card";
import { PetPhotoSlots } from "@/components/pet-photos/PetPhotoSlots";
import type { PetPhotos } from "@/components/pet-photos/usePetPhotos";

export function PhotoCard({ photos }: { photos: PetPhotos }) {
  return (
    <Card title="사진">
      <p className="-mt-2 mb-3 text-[13px] text-(--sub)">
        {photos.images.length > 0
          ? "메인에서 만날 모습은 아직 만들어지지 않았어요."
          : "메인에서 만날 모습을 만들 때 이 사진을 써요."}
      </p>
      <PetPhotoSlots photos={photos} tone="profile" />
    </Card>
  );
}
