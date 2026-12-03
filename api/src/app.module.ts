import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { validateEnvironment } from './config/environment.js';
import { HealthController } from './health/health.controller.js';
import { PostgresClassroomRelay } from './realtime/postgres-classroom-relay.js';
import { ClassroomGateway } from './realtime/classroom.gateway.js';
import { ConnectionsModule } from './connections/connections.module.js';
import { LessonsModule } from './lessons/lessons.module.js';
import { TasksModule } from './tasks/tasks.module.js';
import { AuthModule } from './auth/auth.module.js';
import { HomeworkModule } from './homework/homework.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    AuthModule,
    ConnectionsModule,
    TasksModule,
    LessonsModule,
    HomeworkModule,
  ],
  controllers: [HealthController],
  providers: [
    ClassroomGateway,
    {
      provide: PostgresClassroomRelay,
      useFactory: (config: ConfigService) =>
        new PostgresClassroomRelay(config.get<string>('DATABASE_URL_UNPOOLED')),
      inject: [ConfigService],
    },
  ],
})
export class AppModule {}
