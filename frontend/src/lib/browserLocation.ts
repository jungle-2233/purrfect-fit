export function locateBrowser(): Promise<{ latitude: number; longitude: number; label: string }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("이 브라우저에서는 현재 위치를 확인할 수 없어요."));
      return;
    }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      resolve({ latitude: coords.latitude, longitude: coords.longitude, label: "현재 위치" });
    }, (error) => {
      const message = error.code === 1
        ? "브라우저에서 위치 접근을 허용해 주세요."
        : "현재 위치를 확인하지 못했어요. 다시 시도하거나 위치를 변경해 주세요.";
      reject(new Error(message));
    }, { timeout: 6000, maximumAge: 60000 });
  });
}
