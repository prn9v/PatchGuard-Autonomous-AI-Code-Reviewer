FROM gradle:8-jdk21 AS gradle

FROM maven:3.9-eclipse-temurin-21
COPY --from=gradle /opt/gradle /opt/gradle
RUN ln -s /opt/gradle/bin/gradle /usr/local/bin/gradle
COPY maven-resolve artifact.pom.xml resolve.init.gradle /opt/patchguard/
COPY seed /tmp/seed
# Surefire downloads its JUnit support only when tests run, so it is stored here for projects that use the default version.
RUN chmod 755 /opt/patchguard/maven-resolve \
  && mvn -B -ntp -q -Dmaven.repo.local=/opt/patchguard/m2 -f /tmp/seed/junit5/pom.xml test \
  && mvn -B -ntp -q -Dmaven.repo.local=/opt/patchguard/m2 -f /tmp/seed/junit4/pom.xml test \
  && rm -rf /tmp/seed && chmod -R a+rX /opt/patchguard
RUN groupadd --gid 10001 sandbox && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin sandbox \
  && find / -xdev -perm /6000 -type f -exec chmod a-s {} +
ENV MAVEN_CONFIG=/tmp/.m2
USER 10001:10001
CMD ["true"]
