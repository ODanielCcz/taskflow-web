FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --chown=10001:10001 build/libs/taskflow-notifications.jar /app/taskflow-notifications.jar
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java","-XX:MaxRAMPercentage=70.0","-jar","/app/taskflow-notifications.jar"]
