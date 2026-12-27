import ExpoModulesCore

// The shapes of `src/car/car-screens.ts`, as JavaScript sends them.

struct CarCoworkerRecord: Record {
  @Field var id: String = ""
  @Field var name: String = ""
}

struct CarSectionRecord: Record {
  @Field var header: String?
  @Field var items: [CarCoworkerRecord] = []
}

struct CarButtonRecord: Record {
  @Field var id: String = ""
  @Field var symbol: String = ""
}

struct CarStateRecord: Record {
  @Field var id: String = ""
  @Field var title: String = ""
  @Field var repeats: Bool = false
}

struct CarScreenRecord: Record {
  @Field var kind: String = ""
  @Field var title: String?
  @Field var action: String?
  @Field var sections: [CarSectionRecord] = []
  @Field var coworker: CarCoworkerRecord?
  @Field var state: CarStateRecord?
  @Field var leading: [CarButtonRecord] = []
  @Field var trailing: [CarButtonRecord] = []
}

struct CarEntryRecord: Record {
  @Field var key: String = ""
  @Field var screen: CarScreenRecord = CarScreenRecord()
}
