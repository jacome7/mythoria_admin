CREATE TABLE "marketing_daily" (
	"day" date NOT NULL,
	"source" varchar(24) NOT NULL,
	"origin" varchar(10) NOT NULL,
	"timezone" varchar(64) NOT NULL,
	"currency" varchar(3),
	"figures" jsonb NOT NULL,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketing_daily_day_source_origin_pk" PRIMARY KEY("day","source","origin")
);
